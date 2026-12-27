import { queryOptions } from "@tanstack/react-query";

import {
  LOGO_LOAD_TIMEOUT_MS,
  LOGO_REFERRER_POLICY,
  type LogoLoad,
  safeLogoUrl,
} from "./brand";

/** The part of an image element that the load check uses (a test passes its own). */
export interface LogoImage {
  onload: unknown;
  onerror: unknown;
  referrerPolicy: string;
  src: string;
}

export const LOGO_LOAD_ERROR = "The organisation's logo could not be loaded.";

/**
 * Loads the logo once, before a page renders it. A logo that fails, or whose host does not
 * answer in `LOGO_LOAD_TIMEOUT_MS`, is never rendered. An address that does not pass
 * `safeLogoUrl` unchanged is refused with no request.
 */
export function loadLogo(
  url: string,
  createImage: () => LogoImage = () => new Image(),
): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    if (safeLogoUrl(url) !== url) {
      reject(new Error(LOGO_LOAD_ERROR));
      return;
    }
    const image = createImage();
    // One answer only: the image's own, or the time limit for a host that never answers.
    const settle = (answer: () => void) => {
      clearTimeout(timer);
      image.onload = null;
      image.onerror = null;
      answer();
    };
    const fail = () => settle(() => reject(new Error(LOGO_LOAD_ERROR)));
    const timer = setTimeout(fail, LOGO_LOAD_TIMEOUT_MS);
    image.onload = () => settle(() => resolve(url));
    image.onerror = fail;
    // Before `src`: the request starts when `src` is set.
    image.referrerPolicy = LOGO_REFERRER_POLICY;
    image.src = url;
  });
}

export const logoKeys = {
  detail: (url: string | null) => ["ajna-brand-logo", url] as const,
};

/** The logo check is not an update of the app's data: a progress indicator leaves it out. */
export const LOGO_QUERY_META = { handlesOwnProgress: true } as const;

/**
 * The logo's load check as a query: one load for every reader, kept for the life of the page.
 * A failed load is final. It does not run again when another reader mounts, on focus or on
 * reconnect.
 */
export const logoQuery = (url: string | null, createImage?: () => LogoImage) =>
  queryOptions({
    queryKey: logoKeys.detail(url),
    queryFn: async () => {
      try {
        return await loadLogo(url ?? "", createImage);
      } catch (error) {
        // Not silent: the page shows a name or the app's mark in place of the image.
        console.warn(LOGO_LOAD_ERROR);
        throw error;
      }
    },
    enabled: !!url,
    retry: false,
    retryOnMount: false,
    staleTime: Infinity,
    gcTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    // The time limit decides, also with no network.
    networkMode: "always",
    meta: LOGO_QUERY_META,
  });

export function logoLoadState(
  status: "pending" | "success" | "error",
): LogoLoad {
  if (status === "success") return "loaded";
  return status === "error" ? "failed" : "loading";
}

/**
 * Does this query count for the app's progress indicator? Pass it to `useIsFetching`:
 * `useIsFetching({ predicate: countsForProgress })`. A query with
 * `meta: { handlesOwnProgress: true }` does not count.
 */
export function countsForProgress(query: {
  meta?: Record<string, unknown>;
}): boolean {
  return !query.meta?.handlesOwnProgress;
}
