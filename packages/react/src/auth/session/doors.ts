/**
 * The door this page's host serves: (org, app, env), its chosen address and its org's portal.
 *
 * The ONE source is the cockpit's resolver (custom-domain design §4, §9; cockpit
 * src/handlers/doors_public.py): `GET {cockpit}/v1/public/doors?host=<host>`. It answers a door
 * for every address that serves one: the platform default `<org>.<app>.<zone>`, an app domain
 * `<org>.<app domain>`, an exact name bound to one org (`app.customer.example`), and later
 * an org domain. The tenant (`X-Tenant-ID`), the same-origin API base, the portal address and
 * the redirect to the chosen address all come from this answer. Nothing reads the host's shape.
 *
 * - 200: the door. Kept in sessionStorage for its host for CACHE_MS (the route's max-age).
 * - 404: no door (the bare app host, an unknown host). No tenant; the miss is not kept.
 * - anything else (503, 429, no answer, a malformed answer): unavailable. FAIL CLOSED: no
 *   tenant is guessed, and the sign-in says it is not available now.
 *
 * Local dev only (owner decision D1, 2026-12-15): with NO cockpit URL, a host
 * `<tenant>.<app>.localhost` names `<tenant>` (the "local" state). Any other host without a
 * cockpit URL has no door.
 *
 * `bootSession()` awaits `loadDoor()` once before anything else, so the synchronous readers
 * (`currentDoor`, `currentDoorState`) see the answer.
 */
import { sessionConfig } from "./config";

export interface Door {
  org: string;
  app: string;
  env: string;
  /** The chosen address of this (org, app): `https://<host>`. */
  address: string;
  /** The org's portal: `https://<host>`. */
  portalAddress: string;
}

export type DoorState =
  | { kind: "door"; door: Door }
  | { kind: "local"; org: string }
  | { kind: "none" }
  | { kind: "unavailable" }
  | { kind: "unloaded" };

export const DOORS_PATH = "/v1/public/doors";
/** sessionStorage: `{host, at, door}` of the last 200. */
export const DOOR_CACHE_KEY = "ajna_door";
export const DOOR_CACHE_MS = 60 * 1000;
/** A resolver that does not answer in this time is unavailable: the page never hangs. */
export const DOOR_TIMEOUT_MS = 5 * 1000;

const FIELDS = ["org", "app", "env", "address", "portal_address"] as const;
const DNS_LABEL = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;
const LOCAL_SUFFIX = ".localhost";
const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;

let state: DoorState = { kind: "unloaded" };
let missingCockpitLogged = false;

/** The host as the resolver compares it: lower case, no port, no trailing dot. */
export function canonicalHost(hostname: string): string {
  const host = hostname.trim().toLowerCase();
  // An IPv6 literal keeps its brackets (its colons are not a port).
  const bare = host.startsWith("[")
    ? host.slice(0, host.indexOf("]") + 1 || host.length)
    : host.split(":")[0];
  return bare.replace(/\.$/, "");
}

/** `https://<host>` exactly (no path, query, fragment, port or user info), or null. */
function originOnly(value: unknown): string | null {
  if (typeof value !== "string") return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  const plain =
    url.protocol === "https:" &&
    !url.username &&
    !url.password &&
    !url.port &&
    (url.pathname === "/" || url.pathname === "") &&
    !url.search &&
    !url.hash &&
    !value.endsWith("/");
  // A door is a DNS name: never an IP literal or a single label.
  const named =
    url.hostname.includes(".") &&
    !IPV4.test(url.hostname) &&
    !url.hostname.startsWith("[");
  return plain && named ? `https://${url.hostname}` : null;
}

/** The resolver's 200 body as a Door, or null when it is not exactly the agreed shape. */
export function parseDoor(body: unknown): Door | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const record = body as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  if (keys.join(",") !== [...FIELDS].sort().join(",")) return null;
  if (FIELDS.some((f) => typeof record[f] !== "string" || !record[f]))
    return null;
  const org = record.org as string;
  const address = originOnly(record.address);
  const portalAddress = originOnly(record.portal_address);
  const app = record.app as string;
  const env = record.env as string;
  if (
    ![org, app, env].every((v) => DNS_LABEL.test(v)) ||
    !address ||
    !portalAddress
  )
    return null;
  return {
    org,
    app,
    env,
    address,
    portalAddress,
  };
}

/** The explicit local mode: `<tenant>.<app>.localhost` (3+ labels) names `<tenant>`. */
function localState(host: string): DoorState {
  if (!host.endsWith(LOCAL_SUFFIX)) return { kind: "none" };
  const labels = host.split(".");
  if (labels.length < 3 || !DNS_LABEL.test(labels[0])) return { kind: "none" };
  return { kind: "local", org: labels[0] };
}

function doorsUrl(cockpit: string, host: string): string {
  const base = cockpit.replace(/\/+$/, "").replace(/\/v1$/, "");
  return `${base}${DOORS_PATH}?host=${encodeURIComponent(host)}`;
}

function readKept(host: string, now: number): Door | null {
  try {
    const raw = sessionStorage.getItem(DOOR_CACHE_KEY);
    if (!raw) return null;
    const kept = JSON.parse(raw) as {
      host?: unknown;
      at?: unknown;
      door?: unknown;
    };
    if (kept.host !== host || typeof kept.at !== "number") return null;
    if (now - kept.at > DOOR_CACHE_MS || now < kept.at) return null;
    const door = kept.door as Partial<Door> | undefined;
    if (!door || typeof door !== "object") return null;
    // Only what parseDoor rebuilds is used: never a stored field it does not know.
    return parseDoor({
      org: door.org,
      app: door.app,
      env: door.env,
      address: door.address,
      portal_address: door.portalAddress,
    });
  } catch {
    return null;
  }
}

function keep(host: string, door: Door, now: number): void {
  try {
    sessionStorage.setItem(
      DOOR_CACHE_KEY,
      JSON.stringify({ host, at: now, door }),
    );
  } catch {
    // A full or blocked storage only costs one more question next time.
  }
}

async function ask(cockpit: string, host: string): Promise<DoorState> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), DOOR_TIMEOUT_MS);
  try {
    return await answerOf(
      await fetch(doorsUrl(cockpit, host), {
        method: "GET",
        credentials: "omit",
        headers: { Accept: "application/json" },
        signal: abort.signal,
      }),
    );
  } catch {
    return { kind: "unavailable" }; // no answer, or no answer in DOOR_TIMEOUT_MS
  } finally {
    clearTimeout(timer);
  }
}

async function answerOf(res: Response): Promise<DoorState> {
  if (res.status === 404) return { kind: "none" };
  if (res.status !== 200) return { kind: "unavailable" };
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    return { kind: "unavailable" };
  }
  const door = parseDoor(body);
  return door ? { kind: "door", door } : { kind: "unavailable" };
}

/** Ask (or reuse a kept answer) for the current page's host, and remember the state. */
export async function loadDoor(): Promise<DoorState> {
  const host = canonicalHost(window.location.hostname);
  const cockpit = sessionConfig().cockpitApiUrl;
  if (!cockpit) {
    state = localState(host);
    if (
      state.kind === "none" &&
      !host.endsWith(LOCAL_SUFFIX) &&
      !missingCockpitLogged
    ) {
      missingCockpitLogged = true;
      console.error(
        "ajna session: no cockpit URL (configureAppSession cockpitApiUrl, from " +
          "VITE_COCKPIT_API_URL), so this page names no organisation and cannot sign in",
      );
    }
    return state;
  }
  const now = Date.now();
  const kept = readKept(host, now);
  if (kept) {
    state = { kind: "door", door: kept };
    return state;
  }
  state = await ask(cockpit, host);
  if (state.kind === "door") keep(host, state.door, now);
  return state;
}

/** What loadDoor found ("unloaded" before it ran). */
export function currentDoorState(): DoorState {
  return state;
}

/** The resolver's door for this page, or null (no door, local mode, unavailable, unloaded). */
export function currentDoor(): Door | null {
  return state.kind === "door" ? state.door : null;
}

/** The tenant this page's door names (the resolver's org, or the local mode's), or "". */
export function doorTenant(): string {
  if (state.kind === "door") return state.door.org;
  if (state.kind === "local") return state.org;
  return "";
}

interface PageWhere {
  hostname: string;
  pathname: string;
  search: string;
}

/**
 * Where to send this page so it is on its door's chosen address (design §8), or null to stay.
 * `/api` never moves: server clients and a sign-in already under way keep working.
 */
export function doorRedirectUrl(here: PageWhere, door: Door): string | null {
  if (here.pathname === "/api" || here.pathname.startsWith("/api/"))
    return null;
  const chosen = new URL(door.address).hostname;
  if (canonicalHost(here.hostname) === chosen) return null;
  return `${door.address}${here.pathname}${here.search}`;
}

/** Tests only: forget the loaded state. */
export function resetDoorForTests(): void {
  state = { kind: "unloaded" };
}

/** Tests only: set the loaded state, as loadDoor would (the resolver itself: doors.test.ts). */
export function setDoorStateForTests(next: DoorState): void {
  state = next;
}
