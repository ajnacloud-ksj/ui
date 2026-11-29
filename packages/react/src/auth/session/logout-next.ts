/**
 * The logout's `next` (ajna-cloud-sdk 4.10.0): `POST /v1/auth/logout` answers
 * `200 {"ok": true, "next"?: "https://<org>.<zone>/<portal logout path>?return_to=..."}`.
 *
 * `next` is present only in platform mode with AJNA_SIGNIN_ZONE set. It is a feature check on a
 * field, not an error fallback. The page follows `next` only when it is the org portal this page
 * signs out to anyway: https, no userinfo, and the same origin as resolvePortalUrl() (so no other
 * host of the zone, no port, no look-alike). Anything else is not followed, and the sign-out goes
 * to portalSignOutUrl() as before.
 */
import { resolvePortalUrl } from "./portal-url";

/** The body of a `{success, data}` envelope, else the body itself. */
function unwrap(body: unknown): unknown {
  if (body && typeof body === "object" && "success" in body && "data" in body) {
    return (body as { data: unknown }).data;
  }
  return body;
}

/** The `next` to go to after a logout, or null when there is none or it is not the org portal. */
export function logoutNextUrl(
  body: unknown,
  hostname: string = window.location.hostname,
): string | null {
  const data = unwrap(body);
  if (!data || typeof data !== "object") return null;
  const next = (data as { next?: unknown }).next;
  if (typeof next !== "string" || !next) return null;
  let url: URL;
  try {
    // No base: a relative or protocol-relative value throws and is not followed.
    url = new URL(next);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password) return null;
  let portal: URL;
  try {
    portal = new URL(resolvePortalUrl(hostname));
  } catch {
    return null;
  }
  if (portal.protocol !== "https:" || url.origin !== portal.origin) return null;
  return url.href;
}
