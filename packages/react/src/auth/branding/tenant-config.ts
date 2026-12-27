import { type QueryClient, queryOptions } from "@tanstack/react-query";

import { ORG_SLUG } from "../shared/org-slug";
import type { TenantBrandConfig } from "./brand";
import type { OrgBrandStatus } from "./use-org-brand";

/** The platform's public tenant config answer. The brand reads only its name and logo. */
export interface TenantConfig extends TenantBrandConfig {
  tenant_id: string;
  display_name?: string;
  logo_url?: string;
  [key: string]: unknown;
}

/** A reader of one tenant's config: the config, null for "no config" (404), or it throws. */
export type TenantConfigFetcher<T extends TenantBrandConfig> = (
  slug: string,
) => Promise<T | null>;

/** The config is read again when the page is visible again, at most this often. */
export const TENANT_CONFIG_RECHECK_MS = 5 * 60 * 1000;

/** How many times a FAILED read is tried again before the error state. */
export const TENANT_CONFIG_RETRIES = 2;

const NOT_FOUND = 404;
const CACHE_PREFIX = "__tc_";

export const tenantConfigKeys = {
  detail: (slug: string) => ["tenant-config", slug] as const,
};

/**
 * The public tenant config address, with one `/v1` for either form of the API base. A tenant
 * that is not a slug (`..`, a path, an address) is refused: it throws, and no request is sent.
 */
export function tenantConfigUrl(apiBase: string, slug: string): string {
  if (!ORG_SLUG.test(slug)) throw new Error("tenant config: not a tenant slug");
  const root = apiBase.replace(/\/+$/, "").replace(/\/v1$/, "");
  return `${root}/v1/public/tenant/${encodeURIComponent(slug)}/config`;
}

function asTenantConfig(value: unknown): TenantConfig | null {
  if (!value || typeof value !== "object") return null;
  const id = (value as TenantBrandConfig).tenant_id;
  return typeof id === "string" && id ? (value as TenantConfig) : null;
}

/** The copy of this tenant's config that the tab kept; null when there is no usable copy. */
export function cachedTenantConfig(slug: string): TenantConfig | null {
  if (!slug) return null;
  try {
    const raw = sessionStorage.getItem(CACHE_PREFIX + slug);
    return raw ? asTenantConfig(JSON.parse(raw)) : null;
  } catch {
    // No storage, or a value that is not a config: there is no copy.
    return null;
  }
}

function keepTenantConfig(slug: string, config: TenantConfig | null): void {
  try {
    if (config) {
      sessionStorage.setItem(CACHE_PREFIX + slug, JSON.stringify(config));
    } else {
      sessionStorage.removeItem(CACHE_PREFIX + slug);
    }
  } catch {
    // The tab's copy is optional: the read itself has answered.
  }
}

/**
 * Reads the organisation's public config (`GET /v1/public/tenant/{slug}/config`).
 *
 * - A good answer gives the config. The tab keeps a copy (`cachedTenantConfig`).
 * - A 404 gives null: the platform has no config for this tenant. This is an answer.
 * - Every other result throws: a 5xx, a 403, no network, or an answer that is not a config. A
 *   failed read is never "no config", so the query is in its error state and reads again.
 */
export async function fetchTenantConfig(
  apiBase: string,
  slug: string,
  fetchImpl: typeof fetch = fetch,
): Promise<TenantConfig | null> {
  const response = await fetchImpl(tenantConfigUrl(apiBase, slug));
  if (response.status === NOT_FOUND) {
    keepTenantConfig(slug, null);
    return null;
  }
  if (!response.ok) throw new Error(`tenant config ${response.status}`);
  const body: unknown = await response.json();
  const envelope = body as { data?: unknown } | null;
  const config = asTenantConfig(envelope?.data ?? body);
  if (!config) throw new Error("tenant config: the answer is not a config");
  keepTenantConfig(slug, config);
  return config;
}

/**
 * ONE query for every reader of the tenant config (the brand, the idle limit, the boot
 * prefetch), so a page sends one GET. The data is null for "no config"; a failed read is the
 * query's error state, after `TENANT_CONFIG_RETRIES` more tries. No tenant, no read.
 */
export const tenantConfigQuery = <T extends TenantBrandConfig>(
  slug: string,
  fetcher: TenantConfigFetcher<T>,
) =>
  queryOptions({
    queryKey: tenantConfigKeys.detail(slug),
    queryFn: () => fetcher(slug),
    enabled: !!slug,
    staleTime: TENANT_CONFIG_RECHECK_MS,
    retry: TENANT_CONFIG_RETRIES,
    refetchOnWindowFocus: true,
  });

/**
 * Starts the read before the app renders, so the brand is normally known at the first render.
 * It is not awaited and never throws: the readers see the query's state.
 */
export function prefetchTenantConfig<T extends TenantBrandConfig>(
  client: Pick<QueryClient, "prefetchQuery">,
  slug: string,
  fetcher: TenantConfigFetcher<T>,
): void {
  if (!slug) return;
  void client.prefetchQuery(tenantConfigQuery(slug, fetcher));
}

export interface TenantConfigStateInput<T extends TenantBrandConfig> {
  /** The tenant of the page's door; "" with no door. */
  tenant: string;
  /** The query's data: undefined with no answer, null for "no config". */
  data: T | null | undefined;
  /** The read failed (after its retries). */
  isError: boolean;
  /** The tab's copy of this tenant's config (`cachedTenantConfig`). */
  cached: T | null;
}

export interface TenantConfigState<T extends TenantBrandConfig> {
  status: OrgBrandStatus;
  config: T | null;
  /** True when `config` is the tab's copy, served after a FAILED read. */
  stale: boolean;
}

/**
 * The inputs of `useOrgBrand` from the tenant config query. An answer always wins. With no
 * answer, the tab's copy of this tenant's config is used: it is this tenant's declared config.
 * With no answer and no copy, the state is `loading`, or `failed` when the read failed.
 */
export function tenantConfigState<T extends TenantBrandConfig>(
  input: TenantConfigStateInput<T>,
): TenantConfigState<T> {
  const { tenant, data, isError, cached } = input;
  if (!tenant) return { status: "ready", config: null, stale: false };
  if (data !== undefined)
    return { status: "ready", config: data, stale: false };
  if (cached) return { status: "ready", config: cached, stale: isError };
  return { status: isError ? "failed" : "loading", config: null, stale: false };
}
