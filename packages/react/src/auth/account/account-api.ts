/**
 * The client for the signed-in person's own routes (`/v1/me…`). Built on the shared platform
 * request: cookie session, CSRF on every write, server codes passed through by name.
 */
import {
  type ClientCode,
  type PlatformClientOptions,
  platformSend,
} from "../shared/platform-request";
import {
  ACCOUNT_ERROR_CODES,
  type AccountErrorCode,
  type AccountMembership,
  type AccountSession,
  type AuthenticatorSetup,
  type Profile,
} from "./account-contract";

const KNOWN = new Set<string>(ACCOUNT_ERROR_CODES);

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
  reauth:
    "Sign in again to make this change: it needs a sign-in from the last hour.",
  forbidden: "You do not have the permission to do this.",
  wrong_password: "The current password is not correct.",
  password_rule: "The new password does not meet the password rule.",
  password_reused: "Choose a password that you did not use before.",
  invalid_code:
    "The code is not correct. Enter the code that your app shows now.",
  setup_expired: "The set-up took too long. Start again.",
  session_not_found: "This session has ended already.",
  contact_admin: "Ask your organisation's admin to help you with this.",
  invalid_value: "A value is not valid. Correct it, then save again.",
  network: "The platform did not answer. Try again in a few minutes.",
  csrf_missing:
    "Your session is missing its security value. Sign in again, then try again.",
};

/** The sentence for an error from this client (or any other thrown value). */
export function accountErrorMessage(error: unknown): string {
  if (error instanceof AccountError) {
    if (error.code === "unexpected")
      return `Unexpected answer from the platform (${error.raw ?? "no code"}).`;
    return MESSAGES[error.code];
  }
  if (error instanceof Error) return error.message;
  return "Unexpected error.";
}

export interface AccountApi {
  profile(): Promise<Profile>;
  updateName(name: string): Promise<void>;
  changePassword(current: string, proposed: string): Promise<void>;
  /** Step-up: the current password, and the current code when an authenticator exists. */
  beginAuthenticator(proof: {
    current_password: string;
    current_code?: string;
  }): Promise<AuthenticatorSetup>;
  verifyAuthenticator(code: string): Promise<void>;
  sessions(): Promise<AccountSession[]>;
  endSession(id: string): Promise<void>;
  signOutEverywhere(): Promise<void>;
  memberships(): Promise<AccountMembership[]>;
}

export type AccountApiOptions = PlatformClientOptions;

export function accountApi(options: AccountApiOptions): AccountApi {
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
      const data = await send<{ scopes: AccountMembership[] }>(
        "GET",
        me("/memberships"),
      );
      return data.scopes;
    },
  };
}
