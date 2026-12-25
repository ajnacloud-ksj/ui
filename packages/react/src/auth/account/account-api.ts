/**
 * The client for the signed-in person's own routes (`/v1/me…`). Built on the shared platform
 * request: cookie session, CSRF on every write, server codes passed through by name.
 */
import { checkEnv, withEnv } from "../members/scoped/scope-api";
import type { ScopeEnv } from "../members/scoped/scope-contract";
import {
  type ClientCode,
  type PlatformClientOptions,
  platformSend,
  SIGN_IN_ENDED_MESSAGE,
  UNEXPECTED_ANSWER_MESSAGE,
} from "../shared/platform-request";
import {
  ACCOUNT_ERROR_CODES,
  type AccountErrorCode,
  type AccountMembership,
  type AccountSession,
  type AuthenticatorProof,
  type AuthenticatorSetup,
  type MembershipRecord,
  type Profile,
} from "./account-contract";

const KNOWN = new Set<string>(ACCOUNT_ERROR_CODES);
const UNAVAILABLE_MESSAGE =
  "This is not available right now. Try again in a few minutes.";

export type AccountClientCode = AccountErrorCode | ClientCode;

export class AccountError extends Error {
  readonly code: AccountClientCode;
  readonly status: number | null;
  /** The server's own code when it is outside the contract (or the HTTP status). */
  readonly raw: string | null;

  constructor(
    code: AccountClientCode,
    status: number | null = null,
    raw: string | null = null,
  ) {
    super(code);
    this.name = "AccountError";
    this.code = code;
    this.status = status;
    this.raw = raw;
  }
}

const MESSAGES: Record<Exclude<AccountClientCode, "unexpected">, string> = {
  sign_in_required: SIGN_IN_ENDED_MESSAGE,
  reauth:
    "Sign in again to make this change: it needs a sign-in from the last hour.",
  forbidden: "You do not have the permission to do this.",
  wrong_password: "The current password is not correct.",
  invalid_password:
    "The platform did not accept the new password. Choose another one that meets the rule and that you did not use before.",
  code_mismatch:
    "The code is not correct. Enter the code that your app shows now.",
  invalid_value: "A value is not valid. Correct it, then save again.",
  rate_limited: "Too many tries. Wait a few minutes, then try again.",
  unavailable: UNAVAILABLE_MESSAGE,
  membership_unavailable: UNAVAILABLE_MESSAGE,
  person_session_required: "Your session ended. Sign in again.",
  not_supported:
    "Your sign-in provider manages this. Change it in your organisation's sign-in account.",
  session_not_found: "This session has ended already.",
  network: "The platform did not answer. Try again in a few minutes.",
  csrf_missing:
    "Your session is missing its security value. Sign in again, then try again.",
};

/** The sentence for an error from this client (or any other thrown value). */
export function accountErrorMessage(error: unknown): string {
  if (error instanceof AccountError) {
    if (error.code === "unexpected") return UNEXPECTED_ANSWER_MESSAGE;
    return MESSAGES[error.code];
  }
  if (error instanceof Error) return error.message;
  return "Unexpected error.";
}

export interface AccountApi {
  profile(): Promise<Profile>;
  updateName(name: string): Promise<void>;
  changePassword(current: string, proposed: string): Promise<void>;
  /**
   * Needs a sign-in within the last hour (403 `reauth`) AND a re-proof: the current password,
   * plus a code from the CURRENT authenticator when one exists (ROLES_MIGRATION.md §8).
   */
  beginAuthenticator(proof: AuthenticatorProof): Promise<AuthenticatorSetup>;
  verifyAuthenticator(code: string): Promise<void>;
  sessions(): Promise<AccountSession[]>;
  endSession(id: string): Promise<void>;
  signOutEverywhere(): Promise<void>;
  /** The person's memberships, each named from the cockpit's `GET /v1/scopes`. */
  memberships(): Promise<AccountMembership[]>;
}

export interface AccountApiOptions extends PlatformClientOptions {
  /** The host's env, for the cockpit's `GET /v1/scopes` name lookup only: the person's own
   *  `/v1/me…` routes are served by the host of one env and take none. Required, no default. */
  env: ScopeEnv;
}

/** The person's scope names, from `GET /v1/scopes` per org (and once for the platform). */
async function namesOf(
  send: <T>(method: string, url: string, body?: unknown) => Promise<T>,
  apiBase: string,
  env: ScopeEnv,
  records: readonly MembershipRecord[],
): Promise<Map<string, string>> {
  const orgs = [
    ...new Set(records.map((r) => r.org).filter((o): o is string => !!o)),
  ];
  const queries = orgs.map(
    (org) => `?${new URLSearchParams({ org }).toString()}`,
  );
  // The platform is never looked up: the cockpit lists scopes only per org (an empty org is
  // 422 unknown_scope); its id and name are fixed.
  const platform: [string, string][] = records.some(
    (r) => r.kind === "platform",
  )
    ? [["platform", "Platform"]]
    : [];
  const lists = await Promise.all(
    queries.map((q) =>
      send<{ scopes: { scope: string; label: string }[] }>(
        "GET",
        withEnv(`${apiBase}/v1/scopes${q}`, env),
      ),
    ),
  );
  return new Map([
    ...platform,
    ...lists.flatMap((l) => l.scopes.map((s) => [s.scope, s.label] as const)),
  ]);
}

export function accountApi(options: AccountApiOptions): AccountApi {
  const env = checkEnv(options.env);
  const me = (rest = "") => `${options.apiBase}/v1/me${rest}`;
  const send = platformSend(
    options,
    KNOWN,
    (code, status, raw) =>
      new AccountError(code as AccountClientCode, status, raw),
  );
  return {
    profile: () => send<Profile>("GET", me()),
    async updateName(name) {
      await send("PUT", me(), { name });
    },
    async changePassword(current, proposed) {
      await send("POST", me("/change-password"), { current, proposed });
    },
    beginAuthenticator: (proof) =>
      send<AuthenticatorSetup>("POST", me("/authenticator/begin"), proof),
    async verifyAuthenticator(code) {
      await send("POST", me("/authenticator/verify"), { code });
    },
    async sessions() {
      const data = await send<{ sessions: AccountSession[] }>(
        "GET",
        me("/sessions"),
      );
      return data.sessions;
    },
    async endSession(id) {
      await send("DELETE", me(`/sessions/${encodeURIComponent(id)}`));
    },
    async signOutEverywhere() {
      await send("POST", me("/sign-out-everywhere"));
    },
    async memberships() {
      const data = await send<{ scopes: MembershipRecord[] }>(
        "GET",
        me("/memberships"),
      );
      const names = await namesOf(send, options.apiBase, env, data.scopes);
      return data.scopes.map((r) => ({
        ...r,
        label: names.get(r.scope) ?? null,
      }));
    },
  };
}
