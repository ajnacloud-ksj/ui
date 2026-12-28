/**
 * The ONE rule for a logo address, for the sign-in page (signin/http.ts) and the app brand
 * (branding/brand.ts). The platform writes logo addresses that it validated, so the rule
 * accepts only the exact written form and refuses everything else.
 */

/** A longer logo address is refused. */
export const LOGO_URL_MAX_LENGTH = 2048;

const LOGO_URL_PREFIX = /^https:\/\/[^/?#]/i;
const LOGO_PROTOCOL = "https:";
const AUTHORITY_START = "https://".length;
const AUTHORITY_END = /[/?#]/;
const LAST_CONTROL_CODE = 0x1f;
const DELETE_CODE = 0x7f;

/** Why an address was refused. It is safe to log: it never holds a part of the address. */
export type LogoUrlRefusal =
  | "not_text"
  | "too_long"
  | "unsafe_character"
  | "not_https"
  | "userinfo"
  | "not_parsed"
  | "own_host"
  | "host_not_listed";

export interface LogoUrlOptions {
  /** When given, the address's host must be one of these, by exact match. */
  hosts?: readonly string[];
  /**
   * The host of the page, which is always refused. The default is `location.hostname`; with no
   * `location` (a server render) or with null, there is no page host to refuse.
   */
  pageHost?: string | null;
}

export type LogoUrlCheck =
  | { url: string; host: string; refusal: null }
  | { url: null; host: string | null; refusal: LogoUrlRefusal };

function hasUnsafeCharacter(candidate: string): boolean {
  if (/\s/.test(candidate) || candidate.includes("\\")) return true;
  return [...candidate].some((character) => {
    const code = character.charCodeAt(0);
    return code <= LAST_CONTROL_CODE || code === DELETE_CODE;
  });
}

function currentPageHost(): string | null {
  const page = (globalThis as { location?: { hostname?: unknown } }).location;
  return typeof page?.hostname === "string" && page.hostname
    ? page.hostname
    : null;
}

function refused(refusal: LogoUrlRefusal, host: string | null): LogoUrlCheck {
  return { url: null, host, refusal };
}

function parse(candidate: string): URL | null {
  try {
    return new URL(candidate);
  } catch {
    return null;
  }
}

/**
 * The rule, with the reason for a refusal. The steps, in order:
 *
 * 1. The value is text, not longer than `LOGO_URL_MAX_LENGTH`, with no white space (outer white
 *    space too), no control character and no backslash.
 * 2. The text starts with a written `https://` and a host. `https:evil` and `https:/api/v1/x`
 *    parse as https addresses, but a browser resolves that raw text against the page.
 * 3. There is no `@` before the path (no username or password, also an empty one).
 * 4. The address parses, and the parsed form obeys the same limits.
 * 5. The host is not the page's own host: that request carries the session cookies.
 * 6. With `hosts`, the host is one of them.
 */
export function checkLogoUrl(
  value: unknown,
  options: LogoUrlOptions = {},
): LogoUrlCheck {
  if (typeof value !== "string" || !value) return refused("not_text", null);
  if (value.length > LOGO_URL_MAX_LENGTH) return refused("too_long", null);
  if (hasUnsafeCharacter(value)) return refused("unsafe_character", null);
  if (!LOGO_URL_PREFIX.test(value)) return refused("not_https", null);
  const authority = value.slice(AUTHORITY_START).split(AUTHORITY_END)[0];
  if (authority.includes("@")) return refused("userinfo", null);
  const url = parse(value);
  if (!url || url.protocol !== LOGO_PROTOCOL || !url.hostname) {
    return refused("not_parsed", null);
  }
  if (url.username || url.password) return refused("userinfo", null);
  if (url.href.length > LOGO_URL_MAX_LENGTH) return refused("too_long", null);
  const host = url.hostname.toLowerCase();
  const pageHost =
    options.pageHost === undefined ? currentPageHost() : options.pageHost;
  if (pageHost && host === pageHost.toLowerCase()) {
    return refused("own_host", host);
  }
  if (options.hosts && !options.hosts.includes(host)) {
    return refused("host_not_listed", host);
  }
  return { url: url.href, host, refusal: null };
}

/**
 * The PARSED form of a logo address that passes the rule, or null. The parsed `href` is
 * returned, never the raw text, so the address that was checked is the address that is used.
 */
export function safeLogoUrl(
  value: unknown,
  options?: LogoUrlOptions,
): string | null {
  return checkLogoUrl(value, options).url;
}
