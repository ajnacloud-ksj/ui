/**
 * The authorize continue's refusal (`?error=` on the sign-in page). The SDK's continue route
 * (ajna-cloud-sdk `ajna_cloud/handlers/signin_host.py`) redirects a refused hand-back to
 * `/auth/login?error=<code>` with a code from ITS allow-list; this list is the same, exactly.
 * Any other value is "unknown": its text is never shown or logged.
 */
export const CONTINUE_ERROR_CODES = [
  "MEMBERSHIP_SUSPENDED",
  "NOT_A_MEMBER",
  "request_expired",
  "access_denied",
  "request_invalid",
] as const;

export type ContinueErrorCode = (typeof CONTINUE_ERROR_CODES)[number];
export type ContinueError = ContinueErrorCode | "unknown";

const KNOWN: ReadonlySet<string> = new Set(CONTINUE_ERROR_CODES);

/** The refusal named by a URL query string, "unknown" for any other value, or null without one. */
export function continueErrorFrom(search: string): ContinueError | null {
  const value = new URLSearchParams(search).get("error");
  if (value === null) return null;
  return KNOWN.has(value) ? (value as ContinueErrorCode) : "unknown";
}

export interface ContinueErrorWindow {
  location: { search: string; pathname: string; hash: string };
  history: {
    state: unknown;
    replaceState(state: unknown, unused: string, url: string): void;
  };
  console: { warn(...args: unknown[]): void };
}

/**
 * On load: the page's refusal (see {@link continueErrorFrom}), then `?error=` is removed from the
 * address (other values, such as `?request=`, stay) so a reload does not show it again. An
 * unknown value is logged once, without its text.
 */
export function takeContinueError(
  win: ContinueErrorWindow = globalThis as unknown as ContinueErrorWindow,
): ContinueError | null {
  const found = continueErrorFrom(win.location.search);
  if (found === null) return null;
  if (found === "unknown")
    win.console.warn("sign-in: an unknown ?error= value was ignored");
  const params = new URLSearchParams(win.location.search);
  params.delete("error");
  const rest = params.toString();
  win.history.replaceState(
    win.history.state,
    "",
    `${win.location.pathname}${rest ? `?${rest}` : ""}${win.location.hash}`,
  );
  return found;
}
