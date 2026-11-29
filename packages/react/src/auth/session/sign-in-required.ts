/**
 * The backend's "sign in to continue" answer (ajna-cloud-sdk 4.10.0, platform mode). A request
 * with NO credential behind a trusted door answers
 *
 *   401 {"error": "Sign in to continue.", "code": "SIGN_IN_REQUIRED",
 *        "sign_in_url": "https://<org>.<app>.<zone>/api/v1/auth/oidc/start"}
 *
 * - There is no session to refresh, so the API client starts the sign-in at once, through the one
 *   loop guard (api-interceptor.ts startSignInAgain → bff-signin.ts beginBffLogin).
 * - The page never navigates to a URL from the answer. It goes to its OWN start
 *   (bffStartBase() + `?return=`). `sign_in_url` is accepted only when its text is exactly that
 *   start: the same origin and path, and nothing else (no userinfo, port, query, fragment, dot
 *   segment, trailing slash or case change). Any other value is reported, and the page still
 *   uses its own start.
 * - Any other 401 (a bad or expired session) is not this answer: one refresh, then the sign-in.
 */
import { bffStartBase } from "./bff-signin";

export const SIGN_IN_REQUIRED_CODE = "SIGN_IN_REQUIRED";

/** Is this the backend's 401 SIGN_IN_REQUIRED answer (no credential on the request)? */
export function isSignInRequired(
  status: number | undefined,
  body: unknown,
): boolean {
  if (status !== 401 || !body || typeof body !== "object") return false;
  return (body as { code?: unknown }).code === SIGN_IN_REQUIRED_CODE;
}

/**
 * The answer's `sign_in_url` when its text is exactly this page's own start, else null. Also
 * null when this page has no same-origin start (a cross-origin API).
 */
export function acceptedSignInUrl(
  raw: unknown,
  ownStart: string | null = bffStartBase(),
): string | null {
  if (!ownStart || typeof raw !== "string" || !raw) return null;
  return raw === ownStart ? raw : null;
}
