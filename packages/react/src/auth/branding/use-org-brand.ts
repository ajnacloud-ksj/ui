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

/** A brand only when `status` is `ready`: a failed read is never shown as the app's own brand. */
export type OrgBrand =
  | { status: "ready"; brand: Brand }
  | { status: "loading" | "failed"; brand: null };

/**
 * The brand that every place of the app reads. The rules are in brand.ts. This hook joins the
 * app's read of the tenant config, the session's company name and the logo's load check. It
 * needs the app's `QueryClientProvider`.
 */
export function useOrgBrand(options: UseOrgBrandOptions): OrgBrand {
  const { config, configStatus, ...rest } = options;
  const input = { ...rest, config: config ?? null };
  const ready = configStatus === "ready";
  const logo = useQuery(
    logoQuery(ready ? (brandLogoSource(input)?.url ?? null) : null),
  );
  if (configStatus !== "ready") return { status: configStatus, brand: null };
  return {
    status: "ready",
    brand: resolveBrand({ ...input, logoLoad: logoLoadState(logo.status) }),
  };
}
