/**
 * ./branding: one organisation brand for every app (logo, name, Powered-by line).
 * See ../README.md. `@tanstack/react-query` is an optional peer, needed only here.
 */

// The rules (no React).
export {
  brandLogoSource,
  cachedBrandName,
  firstText,
  LOGO_LOAD_TIMEOUT_MS,
  LOGO_REFERRER_POLICY,
  LOGO_URL_MAX_LENGTH,
  logoMark,
  orgLogoUrl,
  POWERED_BY_LINE,
  resolveBrand,
  safeLogoUrl,
  slugTitle,
} from "./brand";
export type { LogoUrlOptions, LogoUrlRefusal } from "../shared/logo-url";
export type {
  AppBrand,
  Brand,
  BrandLogoSource,
  BrandLogoState,
  CachedBrandNameInput,
  DeviceBrand,
  LogoLoad,
  LogoMark,
  LogoSource,
  ResolveBrandInput,
  TenantBrandConfig,
} from "./brand";

// The logo's load check.
export {
  countsForProgress,
  loadLogo,
  LOGO_LOAD_ERROR,
  LOGO_QUERY_META,
  logoKeys,
  logoLoadState,
  logoQuery,
} from "./logo-query";
export type { LogoImage } from "./logo-query";

// The read of the tenant config, for an app that moves to the shared query.
export {
  cachedTenantConfig,
  fetchTenantConfig,
  prefetchTenantConfig,
  TENANT_CONFIG_RECHECK_MS,
  TENANT_CONFIG_RETRIES,
  tenantConfigKeys,
  tenantConfigQuery,
  tenantConfigState,
  tenantConfigUrl,
} from "./tenant-config";
export type {
  TenantConfig,
  TenantConfigFetcher,
  TenantConfigState,
  TenantConfigStateInput,
} from "./tenant-config";

// React: the hook, the logo, the opt-in tab icon.
export { useOrgBrand } from "./use-org-brand";
export type {
  OrgBrand,
  OrgBrandStatus,
  UseOrgBrandOptions,
} from "./use-org-brand";
export { BrandLogo } from "./brand-logo";
export type { BrandLogoProps } from "./brand-logo";
export { applyFavicon, faviconLogoUrl, useBrandFavicon } from "./favicon";
export type { AppIcon, FaviconLink } from "./favicon";
