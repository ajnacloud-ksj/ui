/**
 * The ONE request helper of the platform screens (Members, Roles, My account, Org settings).
 * Same-origin JSON with the cookie session. A write without its CSRF value is refused here and
 * never sent. A server code the caller's contract lists passes through; any other answer is
 * "unexpected" and keeps the server's own code, never mapped to another one.
 */

import type { TBffRefreshResult } from "../session/bff-signin";

export type PlatformFetch = (
  url: string,
  init?: RequestInit,
) => Promise<Response>;

/** What the host gives a platform client. */
export interface PlatformClientOptions {
  /** The host's API base, for example "/api" (no trailing slash). */
  apiBase: string;
  fetch?: PlatformFetch;
  /** Reads the CSRF double-submit value; default: the `__Host-ajna_csrf` cookie. */
  csrf?: () => string | null;
  /**
   * Renews an expired cookie session (for example the session module's `refreshBffSession`).
   * Given, a 401 that is not `SIGN_IN_REQUIRED` gets ONE refresh; "refreshed" replays the call
   * once, anything else keeps the 401. Absent: a 401 is the answer.
   */
  refresh?: () => Promise<TBffRefreshResult>;
}

/**
 * The codes the client itself raises: no answer, no CSRF value, a call with no credential at all
 * (SDK 4.10.0: 401 `SIGN_IN_REQUIRED`), or an off-contract answer.
 */
export type ClientCode =
  "network" | "csrf_missing" | "sign_in_required" | "unexpected";

/** The server code for a call that carries no credential (exact literal, on a 401 only). */
export const SIGN_IN_REQUIRED = "SIGN_IN_REQUIRED";

/** The sentence for `sign_in_required`, the same in every platform screen. */
export const SIGN_IN_ENDED_MESSAGE = "Your sign-in has ended. Sign in again.";

/** The sentence for an answer outside a client's contract. The server's own code stays on the
 *  error (for the page's attribute and log), never in the text a person reads. */
export const UNEXPECTED_ANSWER_MESSAGE =
  "The platform gave an answer this page does not know. Try again in a few minutes.";

/** Builds the caller's own error type from a code, the HTTP status and the raw server code. */
export type ErrorFactory<E extends Error> = (
  code: string,
  status: number | null,
  raw: string | null,
  /** The error answer's body (for example `{code, field}`), when there is one. */
  detail?: Readonly<Record<string, unknown>>,
) => E;

const CSRF_COOKIE = "__Host-ajna_csrf";

export function cookieCsrf(): string | null {
  if (typeof document === "undefined") return null;
  for (const part of document.cookie.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === CSRF_COOKIE) return decodeURIComponent(rest.join("="));
  }
  return null;
}

function errorFrom<E extends Error>(
  response: Response,
  body: unknown,
  known: ReadonlySet<string>,
  make: ErrorFactory<E>,
  refreshed?: TBffRefreshResult,
): E {
  const answer: Record<string, unknown> =
    typeof body === "object" && body !== null
      ? { ...(body as Record<string, unknown>) }
      : {};
  delete answer.session_refresh;
  // What the one session refresh answered, when it ran ("refused": the session is over;
  // "failed": transient, try again later). Only the client sets it: a server's copy is dropped.
  const detail = refreshed ? { ...answer, session_refresh: refreshed } : answer;
  const code = detail.code;
  if (response.status === 401 && code === SIGN_IN_REQUIRED)
    return make("sign_in_required", response.status, null, detail);
  if (typeof code === "string" && known.has(code))
    return make(code, response.status, null, detail);
  return make(
    "unexpected",
    response.status,
    typeof code === "string" ? code : `HTTP ${response.status}`,
    detail,
  );
}

/** A `send(method, url, body?)` for one client: its known codes and its error type. */
export function platformSend<E extends Error>(
  options: PlatformClientOptions,
  known: ReadonlySet<string>,
  make: ErrorFactory<E>,
) {
  const fetchImpl: PlatformFetch =
    options.fetch ?? ((url, init) => fetch(url, init));
  const csrf = options.csrf ?? cookieCsrf;
  const refresh = options.refresh;
  // Concurrent 401s on this client share ONE refresh. A refresh that throws counts as "failed".
  let refreshing: Promise<TBffRefreshResult> | null = null;
  const renew = (): Promise<TBffRefreshResult> => {
    if (!refresh) return Promise.resolve("refused");
    if (!refreshing) {
      refreshing = (async () => {
        try {
          return await refresh();
        } catch {
          return "failed" as const;
        }
      })().finally(() => {
        refreshing = null;
      });
    }
    return refreshing;
  };
  async function attempt<T>(
    method: string,
    url: string,
    body: unknown,
    replayed: boolean,
  ): Promise<T> {
    const headers: Record<string, string> = { Accept: "application/json" };
    if (method !== "GET") {
      const token = csrf();
      if (!token) throw make("csrf_missing", null, null);
      headers["X-Ajna-CSRF"] = token;
    }
    // A file goes as it is, with its own type; anything else goes as JSON.
    const file = typeof Blob !== "undefined" && body instanceof Blob;
    if (body !== undefined)
      headers["Content-Type"] = file ? body.type : "application/json";
    let response: Response;
    try {
      response = await fetchImpl(url, {
        method,
        credentials: "same-origin",
        redirect: "error",
        headers,
        body:
          body === undefined ? undefined : file ? body : JSON.stringify(body),
      });
    } catch {
      throw make("network", null, null);
    }
    if (!response.ok) {
      const answer: unknown = await response.json().catch(() => null);
      const code =
        typeof answer === "object" && answer !== null
          ? (answer as Record<string, unknown>).code
          : undefined;
      // An expired session (not a call with no credential): ONE refresh, then ONE replay. The
      // replay reads the CSRF value again (the refresh rotated the session).
      let refreshed: TBffRefreshResult | undefined;
      if (
        response.status === 401 &&
        code !== SIGN_IN_REQUIRED &&
        refresh &&
        !replayed
      ) {
        refreshed = await renew();
        if (refreshed === "refreshed")
          return attempt<T>(method, url, body, true);
      }
      throw errorFrom(response, answer, known, make, refreshed);
    }
    if (response.status === 204) return undefined as T;
    return (await response.json()) as T;
  }
  return function send<T>(
    method: string,
    url: string,
    body?: unknown,
  ): Promise<T> {
    return attempt<T>(method, url, body, false);
  };
}
