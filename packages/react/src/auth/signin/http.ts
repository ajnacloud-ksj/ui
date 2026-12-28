/**
 * The sign-in page's calls to its own backend: GET /v1/auth/config (A1) and the steps routes
 * POST /v1/auth/signin/* (the login port). All are same-origin. The answers are validated and
 * never trusted. The page never talks to an identity provider: the backend's login brick does
 * (Cognito in the cloud, Keycloak locally and on-prem), so the page is the same on every one.
 *
 * Trust is PINNED by the host page from its build constants (review M3, M4): the exact hosts a
 * logo may come from, the zone the org doors must be on and, only where a provider risk script
 * is used, its pool. Nothing is derived from the page's own host name.
 */
import { checkLogoUrl } from "../shared/logo-url";
import { ORG_SLUG } from "../shared/org-slug";
import type { OrgLink, StepPath, StepReply, StepsClient } from "./machine";
import { pendingRequestFrom } from "./pending-request";

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}

export type MfaMode = "OFF" | "OPTIONAL" | "ON";

/** What the sign-in bundle trusts, from its build constants. Fails closed when empty. */
export interface ConfigPins {
  /** The exact hosts a logo may come from (the platform static host). */
  logoHosts: readonly string[];
  /** Org doors must be on this zone or one of its subdomains; null = show no door links. */
  doorZone: string | null;
  /** Where the host routes its backend, e.g. "/api" on the portal's doors. Default "" (root). */
  apiBase?: string;
  /**
   * The pools whose risk-data script the page may load (Cognito threat protection only).
   * A config that names a collector for any other pool is refused. Empty = no collector.
   */
  collectorPoolIds?: readonly string[];
}

/** "" or one or more plain path segments with one leading "/" and no trailing "/". */
const API_BASE = /^(?:\/[A-Za-z0-9_-]+)*$/;

function checkedApiBase(base: string): string {
  if (!API_BASE.test(base))
    throw new ConfigError('config: apiBase must be "" or a path like /api');
  return base;
}

function apiBaseOf(pins: ConfigPins): string {
  return checkedApiBase(pins.apiBase ?? "");
}

export interface PasswordPolicy {
  minLength: number;
  requireUpper: boolean;
  requireLower: boolean;
  requireDigit: boolean;
  requireSymbol: boolean;
}

/** The provider risk-data script (Cognito threat protection), as data. */
export interface Collector {
  url: string;
  poolId: string;
  clientId: string;
}

export interface AuthConfig {
  forgotPassword: boolean;
  /** null when the backend cannot read it (the provider still enforces the real rule). */
  mfaMode: MfaMode | null;
  orgSlug: string | null;
  /** From the pins: the zone the not-a-member page's org doors must be on. */
  doorZone: string | null;
  /** From the pins: the path the host's backend is under ("" or e.g. "/api"). */
  apiBase: string;
  /** null when the backend cannot read it: the page shows no rule list, never a guess. */
  passwordPolicy: PasswordPolicy | null;
  branding: {
    displayName: string;
    appDisplayName: string | null;
    logoUrl: string | null;
    primaryColor: string | null;
  };
  /** The provider's risk-data script, only when the backend configures one. */
  collector: Collector | null;
  bundleVersion: string;
}

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

const POOL_ID = /^([a-z]{2}(?:-[a-z]+)+-\d)_[A-Za-z0-9]+$/;
const CLIENT_ID = /^[a-z0-9]{1,128}$/;
const COLOUR = /^#[0-9a-f]{6}$/i;
const MFA_MODES: readonly MfaMode[] = ["OFF", "OPTIONAL", "ON"];
const MAX_NAME = 40;
/** The widest minimum password length any login brick allows. */
const MIN_PASSWORD_LENGTH = 6;
const MAX_PASSWORD_LENGTH = 99;
/** An error code the backend may send: plain letters, digits and "_" (never free text). */
const CODE = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === "string" ? v : "");

/** An https URL with no userinfo, or null. For an org door only; a logo uses checkLogoUrl. */
function httpsUrl(value: unknown): URL | null {
  if (typeof value !== "string" || !value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password
      ? url
      : null;
  } catch {
    return null;
  }
}

/** The host is the zone itself or one of its subdomains (never "zone.evil.example"). */
function onZone(hostname: string, zone: string): boolean {
  const host = hostname.toLowerCase();
  return host === zone || host.endsWith(`.${zone}`);
}

function collectorUrlFor(region: string): string {
  return `https://amazon-cognito-assets.${region}.amazoncognito.com/amazon-cognito-advanced-security-data.min.js`;
}

/** The collector, only for a pinned pool and the provider's own script for its region. */
function collectorOf(value: unknown, pins: ConfigPins): Collector | null {
  if (value === null || value === undefined) return null;
  if (!isObject(value)) throw new ConfigError("config: collector");
  const poolId = str(value.pool_id);
  const match = POOL_ID.exec(poolId);
  if (!match || !(pins.collectorPoolIds ?? []).includes(poolId))
    throw new ConfigError("config: collector.pool_id is not pinned");
  if (value.url !== collectorUrlFor(match[1] as string))
    throw new ConfigError("config: collector.url");
  const clientId = str(value.client_id);
  if (!CLIENT_ID.test(clientId))
    throw new ConfigError("config: collector.client_id");
  return { url: collectorUrlFor(match[1] as string), poolId, clientId };
}

function minLength(value: unknown): number {
  if (
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    value < MIN_PASSWORD_LENGTH ||
    value > MAX_PASSWORD_LENGTH
  ) {
    throw new ConfigError("config: password_policy.min_length");
  }
  return value;
}

function policyOf(value: unknown): PasswordPolicy | null {
  if (value === null || value === undefined) return null;
  if (!isObject(value)) throw new ConfigError("config: password_policy");
  return {
    minLength: minLength(value.min_length),
    requireUpper: value.require_upper === true,
    requireLower: value.require_lower === true,
    requireDigit: value.require_digit === true,
    requireSymbol: value.require_symbol === true,
  };
}

function mfaModeOf(value: unknown): MfaMode | null {
  if (value === null || value === undefined) return null;
  const mode = str(isObject(value) ? value.mode : undefined) as MfaMode;
  if (!MFA_MODES.includes(mode)) throw new ConfigError("config: mfa.mode");
  return mode;
}

/**
 * The logo URL, only when it passes the library's one logo rule (shared/logo-url.ts) on a
 * pinned host; otherwise null and ONE named line.
 *
 * The rule is "never load an image from a host that is not pinned". Dropping the logo keeps
 * it; failing the whole config would turn an org admin's logo upload into a sign-in outage
 * for their own org. The line names the host only (never the path or query of the URL).
 */
function pinnedLogoUrl(value: unknown, pins: ConfigPins): string | null {
  if (value === null || value === undefined) return null;
  const { url, host } = checkLogoUrl(value, { hosts: pins.logoHosts });
  if (url) return url;
  console.warn(
    `sign-in: LOGO_HOST_NOT_PINNED: the org logo is not shown (host ${
      host ? JSON.stringify(host) : "not a valid https URL"
    })`,
  );
  return null;
}

/** Validate GET /v1/auth/config against the pins. Anything unexpected is refused. */
export function parseAuthConfig(value: unknown, pins: ConfigPins): AuthConfig {
  const apiBase = apiBaseOf(pins);
  if (!isObject(value)) throw new ConfigError("config: not an object");

  const branding = isObject(value.branding) ? value.branding : {};
  // A missing org_slug is a page with no org context, the same as null (review L8).
  const org = branding.org_slug ?? null;
  if (org !== null && !(typeof org === "string" && ORG_SLUG.test(org)))
    throw new ConfigError("config: org_slug");

  const logoUrl = pinnedLogoUrl(branding.logo_url, pins);

  const colourRaw = branding.primary_color;
  if (
    colourRaw !== null &&
    colourRaw !== undefined &&
    !(typeof colourRaw === "string" && COLOUR.test(colourRaw))
  ) {
    throw new ConfigError("config: primary_color");
  }
  const app = isObject(branding.app) ? branding.app : null;
  const flows = isObject(value.flows) ? value.flows : {};
  return {
    forgotPassword: flows.forgot_password === true,
    mfaMode: mfaModeOf(value.mfa),
    orgSlug: org === null ? null : (org as string),
    doorZone: pins.doorZone,
    apiBase,
    passwordPolicy: policyOf(value.password_policy),
    branding: {
      displayName: str(branding.display_name).slice(0, MAX_NAME) || "Ajna",
      appDisplayName: app
        ? str(app.display_name).slice(0, MAX_NAME) || null
        : null,
      logoUrl,
      primaryColor:
        typeof colourRaw === "string" ? colourRaw.toLowerCase() : null,
    },
    collector: collectorOf(value.collector, pins),
    bundleVersion: str(value.bundle_version),
  };
}

/**
 * GET /v1/auth/config. On a page that continues a pending sign-in (`?request=req_…`), the id is
 * sent too: the backend names the app being signed into (branding `display_name`, `app`) only
 * for a valid pending request. `search` defaults to this page's own query string.
 */
export async function fetchAuthConfig(
  pins: ConfigPins,
  fetchImpl: FetchLike = fetch,
  search: string = globalThis.location?.search ?? "",
): Promise<AuthConfig> {
  let response: Response;
  try {
    response = await fetchImpl(authConfigUrl(pins, search), {
      credentials: "same-origin",
      cache: "no-store",
      redirect: "error",
      headers: { Accept: "application/json" },
    });
  } catch {
    throw new ConfigError("config: unreachable");
  }
  if (response.status !== 200)
    throw new ConfigError(`config: HTTP ${response.status}`);
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new ConfigError("config: not JSON");
  }
  return parseAuthConfig(body, pins);
}

/** The config URL: `<apiBase>/v1/auth/config`, plus `?request=<id>` for a valid pending id. */
export function authConfigUrl(pins: ConfigPins, search: string): string {
  const request = pendingRequestFrom(search);
  const base = `${apiBaseOf(pins)}/v1/auth/config`;
  return request === null
    ? base
    : `${base}?request=${encodeURIComponent(request)}`;
}

/** A control character (U+0000-U+001F, U+007F) or a backslash anywhere in the value. */
function hasControlOrBackslash(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f || code === 0x5c) return true;
  }
  return false;
}

/** A "." or ".." path segment, also percent-encoded ("%2e"), which a URL parser collapses. */
function hasDotSegment(path: string): boolean {
  return path.split("/").some((segment) => /^(?:\.|%2e){1,2}$/i.test(segment));
}

/**
 * The value itself when it is a plain same-origin path, else null (review H1).
 *
 * Browsers drop tab/CR/LF, read "\" as "/" and collapse dot segments, so "/\t/evil", "/.//evil"
 * and "/%2e//evil" would all reach "//evil", which is protocol-relative (off-site). So: one leading
 * "/" and never "//"; no control character or backslash; no dot segment; and the parsed URL must
 * keep the base origin and must not start with "//". The ORIGINAL string is returned, never a
 * re-serialised one.
 */
export function safeNextPath(value: unknown): string | null {
  if (
    typeof value !== "string" ||
    !value.startsWith("/") ||
    value.startsWith("//")
  )
    return null;
  if (hasControlOrBackslash(value)) return null;
  const pathPart = value.split(/[?#]/, 1)[0] ?? "";
  if (hasDotSegment(pathPart)) return null;
  const base = "https://base.invalid";
  try {
    const url = new URL(value, base);
    if (url.origin !== base || url.pathname.startsWith("//")) return null;
    return value;
  } catch {
    return null;
  }
}

function orgLinks(value: unknown, zone: string | null): OrgLink[] {
  if (!Array.isArray(value) || zone === null) return [];
  return value.flatMap((o: unknown) => {
    if (!isObject(o)) return [];
    const url = httpsUrl(o.door);
    const slug = str(o.slug);
    return url && onZone(url.hostname, zone) && ORG_SLUG.test(slug)
      ? [
          {
            slug,
            display_name: str(o.display_name).slice(0, MAX_NAME),
            door: url.toString(),
          },
        ]
      : [];
  });
}

export interface StepsClientOptions {
  /** The zone org doors must be on (from the pins); null = no door links. */
  doorZone: string | null;
  /** The backend's path on this host, from AuthConfig.apiBase. Default "" (root). */
  apiBase?: string;
}

/**
 * POST /v1/auth/signin/<step> on the sign-in host. The state between steps is the backend's,
 * behind an HttpOnly cookie: the page holds no provider session, token or secret, and nothing
 * here is stored. A 200 answer is returned as data for the machine to check; any other answer
 * is reduced to its code (letters, digits and "_" only, else "unavailable").
 */
export function httpStepsClient(
  options: StepsClientOptions,
  fetchImpl: FetchLike = fetch,
): StepsClient {
  // Validated here too, not only in parseAuthConfig: a host can build this client itself.
  const apiBase = checkedApiBase(options.apiBase ?? "");
  return {
    async post(
      step: StepPath,
      body: Record<string, unknown>,
    ): Promise<StepReply> {
      let response: Response;
      try {
        response = await fetchImpl(`${apiBase}/v1/auth/signin/${step}`, {
          method: "POST",
          credentials: "same-origin",
          // Never re-send a password to wherever a redirect points.
          redirect: "error",
          cache: "no-store",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify(body),
        });
      } catch {
        return { ok: false, status: 0, code: "unavailable", orgs: [] };
      }
      const answer: unknown = await response.json().catch(() => null);
      if (response.status === 200 && isObject(answer))
        return { ok: true, body: answer };
      const raw = isObject(answer) ? str(answer.code) : "";
      // A CSRF refusal (the steps' own "csrf_failed", or a 403 with no code of the steps: the
      // cookie layer's {"error":"forbidden"}) is fixed by loading the page again: say so.
      // The session route's token_invalid asks for a new sign-in, as session_expired does.
      const code =
        raw === "csrf_failed"
          ? "reload"
          : raw === "token_invalid"
            ? "session_expired"
            : CODE.test(raw)
              ? raw
              : response.status === 429
                ? "rate_limited"
                : response.status === 403
                  ? "reload"
                  : "unavailable";
      return {
        ok: false,
        status: response.status,
        code,
        orgs:
          code === "not_org_member" && isObject(answer)
            ? orgLinks(answer.orgs, options.doorZone)
            : [],
      };
    },
  };
}
