/**
 * The one rule for the brand an app shows.
 *
 * The organisation's logo and name come ONLY from the platform's tenant config answer
 * (`GET /v1/public/tenant/{slug}/config`: `logo_url`, `display_name`). When that answer has a
 * logo that passes `safeLogoUrl`, the app shows the organisation's brand. In every other case
 * the app shows its own brand, by its own rule. Nothing here names an app, an organisation, a
 * host or a colour: the app supplies its own name and mark.
 */

/** The logo is on another host: the request names no page of the app. */
export const LOGO_REFERRER_POLICY = "no-referrer";

/** How long the logo's load check waits for the host before the logo counts as failed. */
export const LOGO_LOAD_TIMEOUT_MS = 10_000;

/** A longer logo address is refused. */
export const LOGO_URL_MAX_LENGTH = 2048;

/** The first words of the line that credits the app next to an organisation's brand. */
export const POWERED_BY_PREFIX = "Powered by";

const LOGO_URL_PREFIX = /^https:\/\/[^/?#]/i;
const LOGO_PROTOCOL = "https:";
const AUTHORITY_START = "https://".length;
const AUTHORITY_END = /[/?#]/;
const LAST_CONTROL_CODE = 0x1f;
const DELETE_CODE = 0x7f;

/** How far the logo's load check is: only a logo that loaded is rendered. */
export type LogoLoad = "loading" | "loaded" | "failed";

/** Who supplied a logo: the platform's config answer, or the settings saved on this device. */
export type LogoSource = "platform" | "device";

/**
 * The logo, for display text:
 * - `default` the app's own mark (no platform logo and no device logo);
 * - `custom`  a platform or device logo that loaded;
 * - `loading` that logo has not answered yet;
 * - `failed`  that logo could not be loaded.
 */
export type BrandLogoState = "default" | "custom" | "loading" | "failed";

/** What stands in the logo's place (`BrandLogo` renders it). */
export type LogoMark = "image" | "pending" | "initial" | "own";

/** The app's own brand. The app supplies it; the library has no default. */
export interface AppBrand {
  name: string;
  /** The app's own image (an asset of the app). Leave it out when the app's mark is an icon. */
  logoUrl?: string | null;
}

/** The part of the platform's tenant config answer that the brand reads. */
export interface TenantBrandConfig {
  tenant_id?: unknown;
  display_name?: unknown;
  logo_url?: unknown;
}

/** A name and logo saved on this device. They are shown, but are never the organisation's. */
export interface DeviceBrand {
  name?: string | null;
  logoUrl?: string | null;
}

export interface ResolveBrandInput {
  app: AppBrand;
  /** The platform's tenant config answer; null when there is none. */
  config: TenantBrandConfig | null;
  /** The signed-in session's company name, when the app's session has one. */
  companyName?: string | null;
  /** The tenant id or slug of the page's door. */
  tenant?: string | null;
  device?: DeviceBrand | null;
  /**
   * The name the app shows with NO platform logo, by the app's own rule. Without it the name is
   * the device's saved name, then the app's name.
   */
  ownName?: string | null;
  /** The load check of the logo that `brandLogoSource` names. */
  logoLoad: LogoLoad;
}

export interface Brand {
  /** True ONLY when the platform supplied a logo that passes `safeLogoUrl`. */
  org: boolean;
  /** The organisation's name, or the app's no-logo name. */
  name: string;
  /** The image to render; null with no image, while a logo loads, and after an org logo failed. */
  logoUrl: string | null;
  /** Who supplied the checked logo; null when the app shows its own mark by rule. */
  logoSource: LogoSource | null;
  logoState: BrandLogoState;
  /** The text line next to an organisation's brand; null without one. */
  poweredBy: string | null;
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function hasUnsafeCharacter(candidate: string): boolean {
  if (/\s/.test(candidate) || candidate.includes("\\")) return true;
  return [...candidate].some((character) => {
    const code = character.charCodeAt(0);
    return code <= LAST_CONTROL_CODE || code === DELETE_CODE;
  });
}

/**
 * The PARSED form of an absolute `https://host/...` address, or null.
 *
 * The written `https://` and a host are required: `https:evil` and `https:/api/v1/x` parse as
 * https addresses, but a browser resolves that raw text against the page (a same-origin request
 * with the session cookie). An address with a username, a password, an `@` before the path, a
 * backslash, white space or a control character is refused, and so is one longer than
 * `LOGO_URL_MAX_LENGTH`. The parsed `href` is returned, never the raw text, so the address that
 * was checked is the address that is rendered.
 */
export function safeLogoUrl(value: unknown): string | null {
  // Not trimmed: the text must START with `https://`, and white space anywhere is refused.
  const candidate = typeof value === "string" ? value : "";
  if (!candidate || candidate.length > LOGO_URL_MAX_LENGTH) return null;
  if (hasUnsafeCharacter(candidate) || !LOGO_URL_PREFIX.test(candidate)) {
    return null;
  }
  const authority = candidate.slice(AUTHORITY_START).split(AUTHORITY_END)[0];
  if (authority.includes("@")) return null;
  try {
    const url = new URL(candidate);
    if (
      url.protocol !== LOGO_PROTOCOL ||
      !url.hostname ||
      url.username ||
      url.password ||
      url.href.length > LOGO_URL_MAX_LENGTH
    ) {
      return null;
    }
    return url.href;
  } catch {
    return null;
  }
}

/** The organisation's logo in the platform's config answer, when it passes `safeLogoUrl`. */
export function orgLogoUrl(config: TenantBrandConfig | null): string | null {
  return safeLogoUrl(config?.logo_url);
}

export interface BrandLogoSource {
  url: string;
  source: LogoSource;
}

/**
 * The logo that the load check runs for: the platform's logo, else the device's saved logo.
 * Each one must pass `safeLogoUrl`. Null: there is no logo to check.
 */
export function brandLogoSource(
  input: Pick<ResolveBrandInput, "config" | "device">,
): BrandLogoSource | null {
  const platform = orgLogoUrl(input.config);
  if (platform) return { url: platform, source: "platform" };
  const device = safeLogoUrl(input.device?.logoUrl);
  return device ? { url: device, source: "device" } : null;
}

/** `Powered by <app name>`: plain text, shown next to an organisation's brand. */
export function poweredByLine(appName: string): string {
  return `${POWERED_BY_PREFIX} ${appName}`;
}

const LOGO_STATES: Readonly<Record<LogoLoad, BrandLogoState>> = {
  loaded: "custom",
  loading: "loading",
  failed: "failed",
};

/**
 * The brand to show. This function decides only the organisation's brand. With no platform
 * logo, the name and the mark are the app's own (`ownName`, `app`, `device`).
 */
export function resolveBrand(input: ResolveBrandInput): Brand {
  const { app, config, logoLoad } = input;
  const logo = brandLogoSource(input);
  const loaded = logo && logoLoad === "loaded" ? logo.url : null;
  if (logo?.source === "platform") {
    return {
      org: true,
      name:
        text(config?.display_name) ||
        text(input.companyName) ||
        text(config?.tenant_id) ||
        text(input.tenant) ||
        app.name,
      logoUrl: loaded,
      logoSource: "platform",
      logoState: LOGO_STATES[logoLoad],
      poweredBy: poweredByLine(app.name),
    };
  }
  const ownLogoUrl = text(app.logoUrl) || null;
  const own = {
    org: false,
    name: text(input.ownName) || text(input.device?.name) || app.name,
    poweredBy: null,
  };
  if (!logo) {
    return {
      ...own,
      logoUrl: ownLogoUrl,
      logoSource: null,
      logoState: "default",
    };
  }
  return {
    ...own,
    // A device logo that failed gives way to the app's own mark, never to an initial.
    logoUrl: logoLoad === "failed" ? ownLogoUrl : loaded,
    logoSource: "device",
    logoState: LOGO_STATES[logoLoad],
  };
}

/**
 * What stands in the logo's place. `brokenUrl` is an address whose `<img>` failed after the
 * load check passed: it is not shown again. An organisation's logo that cannot be shown gives
 * its initial; every other case gives the app's own mark.
 */
export function logoMark(brand: Brand, brokenUrl: string | null): LogoMark {
  if (brand.logoUrl && brand.logoUrl !== brokenUrl) return "image";
  if (brand.logoState === "loading") return "pending";
  return brand.org ? "initial" : "own";
}

export type CachedBrandNameInput = Pick<
  ResolveBrandInput,
  "app" | "config" | "companyName" | "tenant" | "ownName"
>;

/**
 * The brand's name for a place with no query provider (a crash screen). `config` is the copy of
 * the organisation's config that the tab kept. The function sends nothing.
 */
export function cachedBrandName(input: CachedBrandNameInput): string {
  return resolveBrand({ ...input, logoLoad: "loading" }).name;
}
