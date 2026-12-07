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
  /** R1: an admin with no authenticator: enter the code we emailed, then the set-up. */
  | { step: "admin_email_code" }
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
  // The dedicated sign-in host (ajna-cloud-sdk#817): no request, no door for it, or a flow of
  // another request/door. Each one means "start again from the app".
  "request_required",
  "door_unknown",
  "flow_mismatch",
  "invalid_request",
  "MEMBERSHIP_SUSPENDED",
  "not_org_member",
  "forbidden",
  "admin_mfa_contact_admin",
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
  "request_required",
  "door_unknown",
  "flow_mismatch",
  "MEMBERSHIP_SUSPENDED",
  // a host's account refusal without its own code (the SDK's _refusal default)
  "forbidden",
  // an admin with no authenticator and no verified email (R1): only an administrator can help
  "admin_mfa_contact_admin",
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

  /** ``body`` plus the pending request, when this page continues one. The dedicated sign-in
   *  host (ajna-cloud-sdk#817) takes the door from it on EVERY step; other hosts ignore it. */
  function withRequest(body: Record<string, unknown>): Record<string, unknown> {
    return request ? { ...body, request } : body;
  }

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
    // The app must start again: this request cannot sign anyone in any more.
    if (
      code === "request_expired" ||
      code === "request_required" ||
      code === "door_unknown"
    )
      request = null;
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
        return set({ step: "admin_email_code" });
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

  async function mfaSetup(body: Record<string, unknown>): Promise<StepResult> {
    // The first answer names the step only; the secret comes from mfa-setup/begin.
    const begun =
      typeof body.secret === "string"
        ? ({ ok: true, body } as const)
        : await steps.post("mfa-setup/begin", withRequest({}));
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
      const body = withRequest({ username: who, password });
      return next(await steps.post("password", withContext(body, who)));
    },
    async submitTotp(code) {
      if (state.step !== "totp") return stay("session_expired");
      if (!SIX_DIGITS.test(code.trim())) return stay("code_mismatch");
      return next(
        await steps.post(
          "totp",
          withContext(withRequest({ code: code.trim() }), username),
        ),
      );
    },
    async submitMfaSetupCode(code) {
      if (state.step !== "mfa_setup") return stay("session_expired");
      if (!SIX_DIGITS.test(code.trim())) return stay("code_mismatch");
      return next(
        await steps.post(
          "mfa-setup/verify",
          withRequest({ code: code.trim() }),
        ),
      );
    },
    async submitAdminEmailCode(code) {
      if (state.step !== "admin_email_code") return stay("session_expired");
      if (!SIX_DIGITS.test(code.trim())) return stay("code_mismatch");
      return next(
        await steps.post("admin-email", withRequest({ code: code.trim() })),
      );
    },
    async submitNewPassword(password) {
      if (state.step !== "new_password") return stay("session_expired");
      return next(
        await steps.post(
          "new-password",
          withContext(withRequest({ password }), username),
        ),
      );
    },
    async startForgot(loginId) {
      const id = loginIdOf(loginId);
      if ("error" in id) return stay(id.error);
      const who = id.username;
      const reply = await steps.post(
        "forgot",
        withContext(withRequest({ username: who }), who),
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
          withRequest({
            username: forgotUsername,
            code: code.trim(),
            password: newPassword,
          }),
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
