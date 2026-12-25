/**
 * My account's shapes (design: portal-org-settings-my-account.md §1, the SDK's `/v1/me…`
 * routes). Every value is the signed-in person's own; the server decides every rule.
 */
import type { ScopeId, ScopeKind } from "../members/scoped/scope-contract";

/** `GET /v1/me` (roles doc §14c "/v1/me as built"). */
export interface Profile {
  user_id: string;
  email: string;
  name: string;
  has_authenticator: boolean;
}

/** The longest name `PUT /v1/me` accepts. */
export const NAME_MAX = 256;

/** The re-proof of `POST /v1/me/authenticator/begin`: `code` only when an authenticator exists. */
export interface AuthenticatorProof {
  password: string;
  code?: string;
}

/**
 * `POST /v1/me/authenticator/begin`'s answer: what the authenticator app scans. The step-up is a
 * sign-in within the last hour (else 403 `reauth`), plus the re-proof above.
 */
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

/** One entry of `GET /v1/me/memberships` (the SDK has no display names). */
export interface MembershipRecord {
  scope: ScopeId;
  kind: ScopeKind;
  org: string | null;
  app_ns: string | null;
  role_name: string;
}

/**
 * A membership with its name for people, joined from the cockpit's `GET /v1/scopes` (which owns
 * names). `label` is null when that list does not name the scope: the screen then says so.
 */
export interface AccountMembership extends MembershipRecord {
  label: string | null;
}

/** Every error code the `/v1/me…` routes answer. */
export const ACCOUNT_ERROR_CODES = [
  "reauth",
  "forbidden",
  "wrong_password",
  "invalid_password",
  "code_mismatch",
  "invalid_value",
  "rate_limited",
  "unavailable",
  "person_session_required",
  "not_supported",
  "session_not_found",
  // The cockpit's 503 on the membership names read (`GET /v1/scopes`): an outage.
  "membership_unavailable",
] as const;
export type AccountErrorCode = (typeof ACCOUNT_ERROR_CODES)[number];
