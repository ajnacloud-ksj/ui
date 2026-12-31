/**
 * The one rule for the brand an app shows.
 *
 * The organisation's logo and name come ONLY from the platform's tenant config answer
 * (`GET /v1/public/tenant/{slug}/config`: `logo_url`, `display_name`). When that answer has a
 * logo that passes `safeLogoUrl`, the app shows the organisation's brand. In every other case
 * the app shows its own brand, by its own rule. Nothing here names an app, an organisation, a
 * host or a colour: the app supplies its own name and mark.
 */

import {
  checkLogoUrl,
  LOGO_URL_MAX_LENGTH,
  type LogoUrlRefusal,
  safeLogoUrl,
} from "../shared/logo-url";
import { POWERED_BY_LINE } from "../shared/powered-by";

export { LOGO_URL_MAX_LENGTH, POWERED_BY_LINE, safeLogoUrl };

/** The logo is on another host: the request names no page of the app. */
export const LOGO_REFERRER_POLICY = "no-referrer";

/** How long the logo's load check waits for the host before the logo counts as failed. */
export const LOGO_LOAD_TIMEOUT_MS = 10_000;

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
  /**
   * The app's own credit words under an organisation's brand ("Powered by" and the product's
   * name). Without text here, the line is `POWERED_BY_LINE`.
   */
  poweredBy?: string | null;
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
  /** The workspace name with NO platform logo, by the app's own rule. Without it: the name. */
  ownWorkspaceName?: string | null;
  /** The account menu's name with NO platform logo. Without it: the name. */
  ownAccountName?: string | null;
  /**
   * The hosts that the PLATFORM logo may be on, by exact match. Without it, the host is not
   * limited. It does not apply to a logo saved on the device (the person chose that address)
   * or to the app's own image.
   */
  logoHosts?: readonly string[];
  /** The load check of the logo that `brandLogoSource` names. */
  logoLoad: LogoLoad;
}

export interface Brand {
  /** True ONLY when the platform supplied a logo that passes `safeLogoUrl`. */
  org: boolean;
  /** The organisation's name, or the app's no-logo name. */
  name: string;
  /** The workspace: page titles and breadcrumbs. The organisation's name with `org`. */
  workspaceName: string;
  /** The account menu's second line. The organisation's name with `org`. */
  accountName: string;
  /** The image to render; null with no image, while a logo loads, and after an org logo failed. */
  logoUrl: string | null;
  /** Who supplied the checked logo; null when the app shows its own mark by rule. */
  logoSource: LogoSource | null;
  logoState: BrandLogoState;
  /**
   * The credit line under an organisation's brand, for the app's screens and its printed or
   * exported documents: the app's own words (`app.poweredBy`, trimmed), else `POWERED_BY_LINE`.
   * Null without an organisation's brand.
   */
  poweredBy: string | null;
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/** The first value that is text with content, trimmed; null when there is none. */
export function firstText(...values: unknown[]): string | null {
  for (const value of values) {
    const found = text(value);
    if (found) return found;
  }
  return null;
}

/** A tenant slug as words ("acme-works" gives "Acme Works"); null for no slug. */
export function slugTitle(slug: string | null | undefined): string | null {
  const words = text(slug).split(/[-_]+/).filter(Boolean);
  if (words.length === 0) return null;
  return words
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

/** How many refused values the warning remembers, so a page never warns without end. */
const MAX_WARNED_VALUES = 100;
const warnedValues = new Set<unknown>();

/** One line per refused value, with the reason only: never a part of the address. */
function warnRefusedLogo(value: unknown, refusal: LogoUrlRefusal): void {
  if (warnedValues.has(value) || warnedValues.size >= MAX_WARNED_VALUES) return;
  warnedValues.add(value);
  console.warn(
    `branding: the organisation's logo is not shown (reason: ${refusal}). The app's own brand is shown.`,
  );
}

/**
 * The organisation's logo in the platform's config answer, when it passes `safeLogoUrl` (and,
 * with `logoHosts`, is on one of those hosts). A logo that is there but is refused gives one
 * console warning.
 */
export function orgLogoUrl(
  config: TenantBrandConfig | null,
  logoHosts?: readonly string[],
): string | null {
  const value = config?.logo_url;
  if (value === undefined || value === null || value === "") return null;
  const check = checkLogoUrl(value, { hosts: logoHosts });
  if (check.refusal) warnRefusedLogo(value, check.refusal);
  return check.url;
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
  input: Pick<ResolveBrandInput, "config" | "device" | "logoHosts">,
): BrandLogoSource | null {
  const platform = orgLogoUrl(input.config, input.logoHosts);
  if (platform) return { url: platform, source: "platform" };
  const device = safeLogoUrl(input.device?.logoUrl);
  return device ? { url: device, source: "device" } : null;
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
    const name =
      firstText(
        config?.display_name,
        input.companyName,
        config?.tenant_id,
        input.tenant,
      ) ?? app.name;
    return {
      org: true,
      name,
      workspaceName: name,
      accountName: name,
      logoUrl: loaded,
      logoSource: "platform",
      logoState: LOGO_STATES[logoLoad],
      poweredBy: text(app.poweredBy) || POWERED_BY_LINE,
    };
  }
  const ownLogoUrl = text(app.logoUrl) || null;
  const name = firstText(input.ownName, input.device?.name) ?? app.name;
  const own = {
    org: false,
    name,
    workspaceName: text(input.ownWorkspaceName) || name,
    accountName: text(input.ownAccountName) || name,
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
  "app" | "config" | "companyName" | "tenant" | "ownName" | "logoHosts"
>;

/**
 * The brand's name for a place with no query provider (a crash screen). `config` is the copy of
 * the organisation's config that the tab kept. The function sends nothing.
 */
export function cachedBrandName(input: CachedBrandNameInput): string {
  return resolveBrand({ ...input, logoLoad: "loading" }).name;
}
