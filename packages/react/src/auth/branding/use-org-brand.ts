import { useQuery } from "@tanstack/react-query";

import {
  type Brand,
  brandLogoSource,
  resolveBrand,
  type ResolveBrandInput,
} from "./brand";
import { logoLoadState, logoQuery } from "./logo-query";

/**
 * - `loading` the read of the organisation's config has not answered;
 * - `ready`   the brand is known (the organisation's, or the app's own);
 * - `failed`  the read of the organisation's config FAILED: no brand is shown.
 */
export type OrgBrandStatus = "loading" | "ready" | "failed";

export interface UseOrgBrandOptions extends Omit<
  ResolveBrandInput,
  "config" | "logoLoad"
> {
  /** The config the app read; it is used only when `configStatus` is `ready`. */
  config: ResolveBrandInput["config"] | undefined;
  /** The state of the app's own read of the tenant config. */
  configStatus: OrgBrandStatus;
}

export interface OrgBrand {
  status: OrgBrandStatus;
  /** Null unless `status` is `ready`: a failed read is never shown as the app's own brand. */
  brand: Brand | null;
}

/**
 * The brand that every place of the app reads. The rules are in brand.ts. This hook joins the
 * app's read of the tenant config, the session's company name and the logo's load check. It
 * needs the app's `QueryClientProvider`.
 */
export function useOrgBrand(options: UseOrgBrandOptions): OrgBrand {
  const { config, configStatus, ...rest } = options;
  const input =
    configStatus === "ready" ? { ...rest, config: config ?? null } : null;
  const logo = useQuery(
    logoQuery(input ? (brandLogoSource(input)?.url ?? null) : null),
  );
  return {
    status: configStatus,
    brand: input
      ? resolveBrand({ ...input, logoLoad: logoLoadState(logo.status) })
      : null,
  };
}
