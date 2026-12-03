/**
 * The pending sign-in's id (`?request=` on the sign-in page), the shape the backend accepts:
 * ajna-cloud-sdk `ajna_cloud/handlers/signin_host.py` `REQUEST_RE`. One copy here, used by the
 * steps machine and by the config read; the contract test pins it to the backend's pattern.
 */
export const PENDING_REQUEST = /^req_[A-Za-z0-9_-]{16,128}$/;

/** The page's pending request id from a URL query string, or null when absent or malformed. */
export function pendingRequestFrom(search: string): string | null {
  const value = new URLSearchParams(search).get("request");
  return value !== null && PENDING_REQUEST.test(value) ? value : null;
}
