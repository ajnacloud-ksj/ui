/**
 * My account's shapes (design: portal-org-settings-my-account.md §1, the SDK's `/v1/me…`
 * routes). Every value is the signed-in person's own; the server decides every rule.
 */
import type { ScopeId, ScopeKind } from "../members/scoped/scope-contract";

/** `GET /v1/me`. */
export interface Profile {
  sub: string;
  email: string;
  name: string;
  has_authenticator: boolean;
}

/** `POST /v1/me/authenticator/begin` (after step-up): what the authenticator app scans. */
export interface AuthenticatorSetup {
  otpauth_uri: string;
  /** The same secret in text, for typing into the app. */
  secret: string;
}

/** One recorded sign-in (owner decision 2026-12-04): never a token. */
export interface AccountSession {
  id: string;
  device: string;
  browser: string;
  started_at: string;
  last_seen_at: string;
  /** Approximate, for example a city and a country. */
  place: string;
  /** True for the session that made this request. */
  current: boolean;
}

/** `GET /v1/me/memberships`: each org and app the person belongs to, with the role. */
export interface AccountMembership {
  scope: ScopeId;
  kind: ScopeKind;
  label: string;
  role_name: string;
}

/** Every error code the `/v1/me…` routes answer. */
export const ACCOUNT_ERROR_CODES = [
  "reauth",
  "forbidden",
  "wrong_password",
  "password_rule",
  "password_reused",
  "invalid_code",
  "setup_expired",
  "session_not_found",
  "contact_admin",
  "invalid_value",
] as const;
export type AccountErrorCode = (typeof ACCOUNT_ERROR_CODES)[number];
