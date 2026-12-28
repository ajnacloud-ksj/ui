import { useEffect } from "react";

import { type Brand, LOGO_REFERRER_POLICY, safeLogoUrl } from "./brand";

/** The app's own tab icon. The app supplies it; the library has no default. */
export interface AppIcon {
  href: string;
  /** The icon's media type, for example "image/svg+xml". */
  type?: string;
}

/** The part of the page's icon link that the swap uses (a test passes its own). */
export interface FaviconLink {
  getAttribute: (name: string) => string | null;
  setAttribute: (name: string, value: string) => void;
  removeAttribute: (name: string) => void;
}

function pageIconLink(): FaviconLink {
  const found = document.querySelector<HTMLLinkElement>('link[rel~="icon"]');
  if (found) return found;
  const link = document.createElement("link");
  link.rel = "icon";
  document.head.appendChild(link);
  return link;
}

/**
 * The logo that may be the tab icon: only a platform or device logo that passed `safeLogoUrl`
 * AND loaded. The app's own image never is.
 */
export function faviconLogoUrl(brand: Brand | null): string | null {
  return brand?.logoState === "custom" ? brand.logoUrl : null;
}

/**
 * Sets the tab icon to the logo. It changes the FIRST `link[rel~="icon"]` of the page only:
 * other icon links (more sizes, `apple-touch-icon`) keep the app's icon. For null, and for an address that does not pass `safeLogoUrl`
 * unchanged, it restores the app's own icon.
 */
export function applyFavicon(
  logoUrl: string | null,
  appIcon: AppIcon,
  findLink: () => FaviconLink = pageIconLink,
): void {
  const link = findLink();
  const logo = logoUrl && safeLogoUrl(logoUrl) === logoUrl ? logoUrl : null;
  if (logo) {
    // Before `href`: the request starts when `href` is set. The logo's type is not known.
    link.setAttribute("referrerpolicy", LOGO_REFERRER_POLICY);
    link.removeAttribute("type");
  } else {
    link.removeAttribute("referrerpolicy");
    if (appIcon.type) link.setAttribute("type", appIcon.type);
    else link.removeAttribute("type");
  }
  const next = logo ?? appIcon.href;
  if (link.getAttribute("href") !== next) link.setAttribute("href", next);
}

/**
 * Opt-in: keeps the tab icon in step with the brand, and restores the app's own icon on
 * unmount. Call it once, next to `useOrgBrand`.
 */
export function useBrandFavicon(brand: Brand | null, appIcon: AppIcon): void {
  const logoUrl = faviconLogoUrl(brand);
  const { href, type } = appIcon;
  useEffect(() => {
    applyFavicon(logoUrl, { href, type });
    return () => applyFavicon(null, { href, type });
  }, [logoUrl, href, type]);
}
