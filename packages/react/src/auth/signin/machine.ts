/**
 * The headless sign-in state machine.
 *
 * It talks ONLY to the sign-in host's steps routes (POST /v1/auth/signin/*, the login port). The
 * backend's login brick talks to the identity provider (Cognito in the cloud, Keycloak locally
 * and on-prem), so this page is the same on every one. The state between steps is the backend's,
 * behind an HttpOnly cookie: this machine keeps no provider session, token or secret. The only
 * sensitive values it holds are the authenticator secret while the person is enrolling (it must
 * be shown) and the username for a pending password reset.
 */
import { safeNextPath } from "./http";
import { expandLoginId, LoginIdError, type LoginIdErrorCode } from "./login-id";
import { PENDING_REQUEST } from "./pending-request";

export interface OrgLink {
  slug: string;
  display_name: string;
  door: string;
}

export type SignInState =
  | { step: "password"; notice?: "password_reset" }
  | { step: "totp" }
  /**
   * R1: an admin with no authenticator: enter the code we emailed, then the set-up.
   * `codeSent` true: a working code exists, mailed at `codeSentAt` (for a code REUSED from an
   * earlier mail in the hour, the FIRST mail's time); false: no working code (the send failed,
   * it was used, or the person is already enrolled), and no `codeSentAt`. `newCodeAfter`: the
   * earliest time a new code may be asked for. All times are Unix epoch SECONDS (SDK #853).
   */
  | {
      step: "admin_email_code";
      codeSent: true;
      codeSentAt: number;
      newCodeAfter: number;
    }
  | { step: "admin_email_code"; codeSent: false; newCodeAfter: number }
  | { step: "mfa_setup"; otpauthUri: string; secret: string }
  | { step: "new_password" }
  | { step: "forgot_code" }
  | { step: "not_member"; orgs: OrgLink[] }
  | { step: "done"; next: string };

/** The codes the steps routes answer (anything else becomes "unavailable"). */
export const STEP_ERROR_CODES = [
  "invalid_credentials",
  "code_mismatch",
  "code_expired",
  "password_policy",
  "rate_limited",
  "session_expired",
  "step_in_progress",
  "mfa_reset_required",
  "request_expired",
  "invalid_request",
  "MEMBERSHIP_SUSPENDED",
  "not_org_member",
  "forbidden",
  "admin_mfa_contact_admin",
  // a security block on a step after the password (SDK #869): the flow ends
  "sign_in_blocked",
  // the SDK cannot name the authenticator entry now (its env setting): the step fails, try later
  "authenticator_name_unavailable",
  // a sign-out whose refresh token could not be ended at the provider (the operator host, SDK S-C)
  "revoke_failed",
  "reload",
  "unavailable",
] as const;

export type StepErrorCode = (typeof STEP_ERROR_CODES)[number];
export type FlowErrorCode = StepErrorCode | LoginIdErrorCode;

export interface StepResult {
  state: SignInState;
  error?: FlowErrorCode;
}

export type StepPath =
  | "password"
  | "totp"
  | "mfa-setup/begin"
  | "mfa-setup/verify"
  | "new-password"
  | "forgot"
  | "forgot/confirm"
  | "admin-email";

export type StepReply =
  | { ok: true; body: Record<string, unknown> }
  | { ok: false; status: number; code: string; orgs: OrgLink[] };

/** POST /v1/auth/signin/<step> on the sign-in host (see http.ts httpStepsClient). */
export interface StepsClient {
  post(step: StepPath, body: Record<string, unknown>): Promise<StepReply>;
}

export interface SignInConfig {
  /** The org of this sign-in page, or null on a page with no org context. */
  orgSlug: string | null;
  /** The pending sign-in this page continues (`?request=`), or null. */
  request?: string | null;
}

export interface SignInDeps {
  config: SignInConfig;
  steps: StepsClient;
  /** A provider risk script's data for this username, if the page loads one. */
  userContextData?: (username: string) => string | undefined;
}

export interface SignInMachine {
  readonly state: SignInState;
  submitPassword(loginId: string, password: string): Promise<StepResult>;
  submitTotp(code: string): Promise<StepResult>;
  submitMfaSetupCode(code: string): Promise<StepResult>;
  /** R1: the 6-digit code the sign-in host emailed to an admin with no authenticator. */
  submitAdminEmailCode(code: string): Promise<StepResult>;
  submitNewPassword(password: string): Promise<StepResult>;
  startForgot(loginId: string): Promise<StepResult>;
  confirmForgot(code: string, newPassword: string): Promise<StepResult>;
  backToPassword(): StepResult;
}

const SIX_DIGITS = /^\d{6}$/;
const BASE32 = /^[A-Z2-7]{16,128}=*$/;
const KNOWN: ReadonlySet<string> = new Set(STEP_ERROR_CODES);
/** Codes that end the backend's flow: the page starts again at the password. */
const ENDS_THE_FLOW: ReadonlySet<StepErrorCode> = new Set([
  "session_expired",
  "mfa_reset_required",
  "request_expired",
  "MEMBERSHIP_SUSPENDED",
  // a host's account refusal without its own code (the SDK's _refusal default)
  "forbidden",
  // an admin with no authenticator and no verified email (R1): only an administrator can help
  "admin_mfa_contact_admin",
  "sign_in_blocked",
]);

function errorCode(code: string): StepErrorCode {
  if (KNOWN.has(code)) return code as StepErrorCode;
  // An answer code this page does not know: logged BY NAME (codes are letters, digits and "_"
  // only, never a secret) so the next "not available" can be traced, then shown as unavailable.
  console.warn(
    `sign-in: an unknown answer code ${JSON.stringify(code)} is shown as "unavailable"`,
  );
  return "unavailable";
}

/** An integer Unix time in SECONDS (not milliseconds, not a string). */
const EPOCH_SECONDS = (v: unknown): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= 0;

export function createSignIn(deps: SignInDeps): SignInMachine {
  const { steps } = deps;
  const orgSlug = deps.config.orgSlug;
  const given = deps.config.request ?? null;
  // A malformed ?request= is refused, never dropped: signing in to "/" instead of the app the
  // person came from would hide the fault.
  const badRequest =
    given !== null && given !== "" && !PENDING_REQUEST.test(given);
  let request: string | null = badRequest || !given ? null : given;

  let state: SignInState = { step: "password" };
  let username: string | undefined;
  let forgotUsername: string | undefined;

  const set = (next: SignInState, error?: FlowErrorCode): StepResult => {
    state = next;
    return error === undefined ? { state } : { state, error };
  };
  const stay = (error: FlowErrorCode): StepResult => ({ state, error });

  function withContext(
    body: Record<string, unknown>,
    who: string | undefined,
  ): Record<string, unknown> {
    const data = who ? deps.userContextData?.(who) : undefined;
    return data ? { ...body, user_context_data: data } : body;
  }

  function refused(reply: Extract<StepReply, { ok: false }>): StepResult {
    const code = errorCode(reply.code);
    if (code === "not_org_member")
      return set({ step: "not_member", orgs: reply.orgs });
    if (code === "request_expired") request = null; // the app must start again
    if (ENDS_THE_FLOW.has(code)) return set({ step: "password" }, code);
    return stay(code);
  }

  /** The backend's next step after a sign-in answer. */
  async function next(reply: StepReply): Promise<StepResult> {
    if (!reply.ok) return refused(reply);
    switch (reply.body.step) {
      case "totp":
        return set({ step: "totp" });
      case "new_password":
        return set({ step: "new_password" });
      case "admin_email_code":
        return adminEmailCode(reply.body);
      case "mfa_setup":
        return mfaSetup(reply.body);
      case "done": {
        const to = safeNextPath(reply.body.next);
        return to ? set({ step: "done", next: to }) : stay("unavailable");
      }
      default:
        return stay("unavailable");
    }
  }

  /**
   * The emailed-code answer, parsed strictly (SDK #853): `code_sent` (boolean) and
   * `new_code_after` (integer epoch seconds) always; `code_sent_at` (integer epoch seconds)
   * present IF AND ONLY IF `code_sent` is true. Anything else is refused by name.
   */
  function adminEmailCode(body: Record<string, unknown>): StepResult {
    const sent = body.code_sent;
    const after = body.new_code_after;
    const hasAt = Object.prototype.hasOwnProperty.call(body, "code_sent_at");
    const at = body.code_sent_at;
    let fault: string | null = null;
    if (typeof sent !== "boolean") fault = "code_sent is not a boolean";
    else if (!EPOCH_SECONDS(after))
      fault = "new_code_after is not integer epoch seconds";
    else if (sent && !EPOCH_SECONDS(at))
      fault = "code_sent is true without integer epoch seconds code_sent_at";
    else if (!sent && hasAt)
      fault = "code_sent is false but code_sent_at is present";
    if (fault !== null) {
      // The field NAMES only (never a value): the next "unavailable" can be traced.
      console.warn(`sign-in: a malformed admin_email_code answer: ${fault}`);
      return stay("unavailable");
    }
    return sent
      ? set({
          step: "admin_email_code",
          codeSent: true,
          codeSentAt: at as number,
          newCodeAfter: after as number,
        })
      : set({
          step: "admin_email_code",
          codeSent: false,
          newCodeAfter: after as number,
        });
  }

  async function mfaSetup(body: Record<string, unknown>): Promise<StepResult> {
    // The first answer names the step only; the secret comes from mfa-setup/begin.
    const begun =
      typeof body.secret === "string"
        ? ({ ok: true, body } as const)
        : await steps.post("mfa-setup/begin", {});
    if (!begun.ok) return refused(begun);
    const secret = begun.body.secret;
    const uri = begun.body.otpauth_uri;
    if (
      typeof secret !== "string" ||
      !BASE32.test(secret) ||
      typeof uri !== "string" ||
      !uri.startsWith("otpauth://totp/")
    )
      return stay("unavailable");
    return set({ step: "mfa_setup", otpauthUri: uri, secret });
  }

  function loginIdOf(
    loginId: string,
  ): { username: string } | { error: LoginIdErrorCode } {
    try {
      return { username: expandLoginId(loginId, orgSlug) };
    } catch (err: unknown) {
      return {
        error: err instanceof LoginIdError ? err.code : "login_id_invalid",
      };
    }
  }

  return {
    get state() {
      return state;
    },
    async submitPassword(loginId, password) {
      if (badRequest) return stay("request_expired");
      const id = loginIdOf(loginId);
      if ("error" in id) return stay(id.error);
      const who = id.username;
      username = who;
      const body: Record<string, unknown> = { username: who, password };
      if (request) body.request = request;
      return next(await steps.post("password", withContext(body, who)));
    },
    async submitTotp(code) {
      if (state.step !== "totp") return stay("session_expired");
      if (!SIX_DIGITS.test(code.trim())) return stay("code_mismatch");
      return next(
        await steps.post("totp", withContext({ code: code.trim() }, username)),
      );
    },
    async submitMfaSetupCode(code) {
      if (state.step !== "mfa_setup") return stay("session_expired");
      if (!SIX_DIGITS.test(code.trim())) return stay("code_mismatch");
      return next(await steps.post("mfa-setup/verify", { code: code.trim() }));
    },
    async submitAdminEmailCode(code) {
      if (state.step !== "admin_email_code") return stay("session_expired");
      if (!SIX_DIGITS.test(code.trim())) return stay("code_mismatch");
      return next(await steps.post("admin-email", { code: code.trim() }));
    },
    async submitNewPassword(password) {
      if (state.step !== "new_password") return stay("session_expired");
      return next(
        await steps.post("new-password", withContext({ password }, username)),
      );
    },
    async startForgot(loginId) {
      const id = loginIdOf(loginId);
      if ("error" in id) return stay(id.error);
      const who = id.username;
      const reply = await steps.post(
        "forgot",
        withContext({ username: who }, who),
      );
      // The backend answers the same whether the account exists; only a throttle or an
      // outage stops here.
      if (!reply.ok) return stay(errorCode(reply.code));
      forgotUsername = who;
      return set({ step: "forgot_code" });
    },
    async confirmForgot(code, newPassword) {
      if (state.step !== "forgot_code" || !forgotUsername)
        return stay("session_expired");
      const reply = await steps.post(
        "forgot/confirm",
        withContext(
          {
            username: forgotUsername,
            code: code.trim(),
            password: newPassword,
          },
          forgotUsername,
        ),
      );
      if (!reply.ok) return stay(errorCode(reply.code));
      forgotUsername = undefined;
      return set({ step: "password", notice: "password_reset" });
    },
    backToPassword() {
      forgotUsername = undefined;
      return set({ step: "password" });
    },
  };
}
