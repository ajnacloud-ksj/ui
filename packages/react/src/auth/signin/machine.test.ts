import { describe, expect, it, vi } from "vitest";

import {
  fakeAuthenticatorSecret,
  fakeOneTimeCode,
  fakeOtpauthUri,
  fakePassword,
} from "../testing/fakes";
import {
  createSignIn,
  type SignInDeps,
  STEP_ERROR_CODES,
  type StepPath,
  type StepReply,
  type StepsClient,
} from "./machine";

// Credential-shaped values are generated at run time, never written here (testing/fakes.ts).
const SECRET = fakeAuthenticatorSecret();
const URI = fakeOtpauthUri(SECRET);
const CODE = fakeOneTimeCode();
const SETUP_CODE = fakeOneTimeCode();
const PASSWORD = fakePassword();
const TEMPORARY = fakePassword();
const NEW_PASSWORD = fakePassword();
const REQUEST = "req_" + "a".repeat(32);

type Call = { step: StepPath; body: Record<string, unknown> };

/** The steps routes, scripted: each call takes the next answer for its step. */
class FakeSteps implements StepsClient {
  readonly calls: Call[] = [];
  private readonly script = new Map<StepPath, StepReply[]>();

  on(step: StepPath, ...replies: StepReply[]): this {
    this.script.set(step, [...(this.script.get(step) ?? []), ...replies]);
    return this;
  }

  async post(
    step: StepPath,
    body: Record<string, unknown>,
  ): Promise<StepReply> {
    this.calls.push({ step, body });
    const next = this.script.get(step)?.shift();
    if (!next) throw new Error(`unexpected call: ${step}`);
    return next;
  }
}

const ok = (body: Record<string, unknown>): StepReply => ({ ok: true, body });
const no = (status: number, code: string, orgs = []): StepReply => ({
  ok: false,
  status,
  code,
  orgs,
});

function machine(steps: FakeSteps, extra: Partial<SignInDeps> = {}) {
  return createSignIn({ config: { orgSlug: "acme" }, steps, ...extra });
}

const SENT_AT = 1_800_000_000;
const NEW_AFTER = SENT_AT + 3600;
/** SDK #853's answer when a working code exists (exactly these keys). */
const EMAIL_CODE = {
  step: "admin_email_code",
  code_sent: true,
  code_sent_at: SENT_AT,
  new_code_after: NEW_AFTER,
};

describe("R1: an admin with no authenticator", () => {
  const SECRET = "JBSWY3DPEHPK3PXP";
  it("the emailed code, then the set-up, then done", async () => {
    const steps = new FakeSteps()
      .on("password", ok(EMAIL_CODE))
      .on(
        "admin-email",
        ok({
          step: "mfa_setup",
          secret: SECRET,
          otpauth_uri: `otpauth://totp/Ajna:ann?secret=${SECRET}&issuer=Ajna`,
        }),
      )
      .on("mfa-setup/verify", ok({ step: "done", next: "/home" }));
    const m = machine(steps);
    expect((await m.submitPassword("ann@acme.test", PASSWORD)).state).toEqual({
      step: "admin_email_code",
      codeSent: true,
      codeSentAt: SENT_AT,
      newCodeAfter: NEW_AFTER,
    });
    expect((await m.submitAdminEmailCode(` ${CODE} `)).state).toMatchObject({
      step: "mfa_setup",
      secret: SECRET,
    });
    expect((await m.submitMfaSetupCode(CODE)).state).toEqual({
      step: "done",
      next: "/home",
    });
    expect(steps.calls.map((c) => c.step)).toEqual([
      "password",
      "admin-email",
      "mfa-setup/verify",
    ]);
    expect(steps.calls[1].body).toEqual({ code: CODE });
  });

  it("a short code is refused before any call; another step's state expires", async () => {
    const steps = new FakeSteps().on("password", ok(EMAIL_CODE));
    const m = machine(steps);
    expect((await m.submitAdminEmailCode(CODE)).error).toBe("session_expired");
    await m.submitPassword("ann@acme.test", PASSWORD);
    expect((await m.submitAdminEmailCode("12345")).error).toBe("code_mismatch");
    expect(steps.calls.map((c) => c.step)).toEqual(["password"]);
  });

  it("no verified email: back to the password with the administrator message", async () => {
    const steps = new FakeSteps().on(
      "password",
      no(403, "admin_mfa_contact_admin"),
    );
    expect(
      await machine(steps).submitPassword("ann@acme.test", PASSWORD),
    ).toEqual({
      state: { step: "password" },
      error: "admin_mfa_contact_admin",
    });
  });
});

describe("the sign-in steps", () => {
  it("password, then the code, then done", async () => {
    const steps = new FakeSteps()
      .on("password", ok({ step: "totp" }))
      .on("totp", ok({ step: "done", next: "/home" }));
    const m = machine(steps);
    expect((await m.submitPassword("Ann@Acme.test", PASSWORD)).state).toEqual({
      step: "totp",
    });
    expect((await m.submitTotp(` ${CODE} `)).state).toEqual({
      step: "done",
      next: "/home",
    });
    expect(steps.calls).toEqual([
      {
        step: "password",
        body: { username: "ann@acme.test", password: PASSWORD },
      },
      { step: "totp", body: { code: CODE } },
    ]);
  });

  it("an invite: new password, then the authenticator (secret from mfa-setup/begin), then done", async () => {
    const steps = new FakeSteps()
      .on("password", ok({ step: "new_password", password_policy: null }))
      .on("new-password", ok({ step: "mfa_setup" }))
      .on(
        "mfa-setup/begin",
        ok({ step: "mfa_setup", secret: SECRET, otpauth_uri: URI }),
      )
      .on("mfa-setup/verify", ok({ step: "done", next: "/" }));
    const m = machine(steps);
    await m.submitPassword("ann@acme.test", TEMPORARY);
    expect((await m.submitNewPassword(NEW_PASSWORD)).state).toEqual({
      step: "mfa_setup",
      otpauthUri: URI,
      secret: SECRET,
    });
    expect((await m.submitMfaSetupCode(SETUP_CODE)).state).toEqual({
      step: "done",
      next: "/",
    });
    expect(steps.calls.map((c) => c.step)).toEqual([
      "password",
      "new-password",
      "mfa-setup/begin",
      "mfa-setup/verify",
    ]);
    expect(steps.calls[3]?.body).toEqual({ code: SETUP_CODE });
  });

  it.each([
    [{ step: "mfa_setup", secret: "not base32!", otpauth_uri: URI }],
    [
      {
        step: "mfa_setup",
        secret: SECRET,
        otpauth_uri: "https://evil.example/",
      },
    ],
  ])("refuses a bad authenticator answer %j", async (begin) => {
    const steps = new FakeSteps()
      .on("password", ok({ step: "mfa_setup" }))
      .on("mfa-setup/begin", ok(begin));
    const r = await machine(steps).submitPassword("ann@acme.test", PASSWORD);
    expect(r).toEqual({ state: { step: "password" }, error: "unavailable" });
  });

  it("never follows an unsafe next", async () => {
    const steps = new FakeSteps().on(
      "password",
      ok({ step: "done", next: "//evil.example" }),
    );
    const r = await machine(steps).submitPassword("ann@acme.test", PASSWORD);
    expect(r.error).toBe("unavailable");
    expect(r.state.step).toBe("password");
  });

  it("sends the pending request, and drops it once the backend says it expired", async () => {
    const steps = new FakeSteps().on(
      "password",
      no(400, "request_expired"),
      ok({ step: "totp" }),
    );
    const m = machine(steps, { config: { orgSlug: "acme", request: REQUEST } });
    expect(await m.submitPassword("ann@acme.test", PASSWORD)).toEqual({
      state: { step: "password" },
      error: "request_expired",
    });
    await m.submitPassword("ann@acme.test", PASSWORD);
    expect(steps.calls[0]?.body.request).toBe(REQUEST);
    expect(steps.calls[1]?.body).not.toHaveProperty("request");
  });

  it("refuses a malformed request id instead of signing in to the wrong place", async () => {
    const steps = new FakeSteps();
    const r = await machine(steps, {
      config: { orgSlug: null, request: "../x" },
    }).submitPassword("ann@acme.test", PASSWORD);
    expect(r.error).toBe("request_expired");
    expect(steps.calls).toEqual([]);
  });

  it("treats an empty request as none", async () => {
    const steps = new FakeSteps().on("password", ok({ step: "totp" }));
    await machine(steps, {
      config: { orgSlug: null, request: "" },
    }).submitPassword("ann@acme.test", PASSWORD);
    expect(steps.calls[0]?.body).not.toHaveProperty("request");
  });

  it("passes a provider risk script's data to OUR backend only", async () => {
    const steps = new FakeSteps().on("password", ok({ step: "totp" }));
    await machine(steps, {
      userContextData: (u) => `data-for-${u}`,
    }).submitPassword("ann@acme.test", PASSWORD);
    expect(steps.calls[0]?.body.user_context_data).toBe(
      "data-for-ann@acme.test",
    );
  });

  it("expands a Login ID with the page's org, and refuses one without an org before any call", async () => {
    const steps = new FakeSteps().on("password", ok({ step: "totp" }));
    await machine(steps).submitPassword("ann", PASSWORD);
    expect(steps.calls[0]?.body.username).toMatch(/^ann\.acme@/);
    const none = new FakeSteps();
    const r = await createSignIn({
      config: { orgSlug: null },
      steps: none,
    }).submitPassword("ann", PASSWORD);
    expect(r.error).toBe("login_id_needs_org");
    expect(none.calls).toEqual([]);
  });

  it("checks a code's shape and the step before any call", async () => {
    const steps = new FakeSteps();
    const m = machine(steps);
    expect((await m.submitTotp(CODE)).error).toBe("session_expired");
    expect((await m.submitMfaSetupCode(CODE)).error).toBe("session_expired");
    expect((await m.submitNewPassword("x")).error).toBe("session_expired");
    expect(steps.calls).toEqual([]);
    steps.on("password", ok({ step: "totp" }));
    await m.submitPassword("ann@acme.test", PASSWORD);
    expect((await m.submitTotp("12345")).error).toBe("code_mismatch");
    expect(steps.calls).toHaveLength(1);
  });

  it("keeps no token and no provider session in its state", async () => {
    const steps = new FakeSteps()
      .on("password", ok({ step: "totp", session: "provider-session" }))
      .on("totp", ok({ step: "done", next: "/", user: { sub: "s1" } }));
    const m = machine(steps);
    await m.submitPassword("ann@acme.test", PASSWORD);
    await m.submitTotp(CODE);
    expect(JSON.stringify(m.state)).not.toMatch(/session|token|pw/);
  });
});

describe("the backend's refusals", () => {
  it.each([
    ["invalid_credentials", "password"],
    ["rate_limited", "password"],
    ["step_in_progress", "password"],
    ["unavailable", "password"],
  ])("%s keeps the page where it is", async (code, step) => {
    const steps = new FakeSteps().on("password", no(400, code));
    const r = await machine(steps).submitPassword("ann@acme.test", PASSWORD);
    expect(r).toEqual({ state: { step }, error: code });
  });

  it.each([
    "session_expired",
    "mfa_reset_required",
    "MEMBERSHIP_SUSPENDED",
    "forbidden",
    "sign_in_blocked",
  ])("%s ends the flow: back to the password", async (code) => {
    const steps = new FakeSteps()
      .on("password", ok({ step: "totp" }))
      .on("totp", no(403, code));
    const m = machine(steps);
    await m.submitPassword("ann@acme.test", PASSWORD);
    expect(await m.submitTotp(CODE)).toEqual({
      state: { step: "password" },
      error: code,
    });
  });

  it("a wrong code stays on the code step", async () => {
    const steps = new FakeSteps()
      .on("password", ok({ step: "totp" }))
      .on("totp", no(400, "code_mismatch"));
    const m = machine(steps);
    await m.submitPassword("ann@acme.test", PASSWORD);
    expect(await m.submitTotp(CODE)).toEqual({
      state: { step: "totp" },
      error: "code_mismatch",
    });
  });

  it("not a member: the org doors the backend gave", async () => {
    const orgs = [
      {
        slug: "globex",
        display_name: "Globex",
        door: "https://globex.example.test/",
      },
    ];
    const steps = new FakeSteps().on("password", {
      ok: false,
      status: 403,
      code: "not_org_member",
      orgs,
    });
    const r = await machine(steps).submitPassword("ann@acme.test", PASSWORD);
    expect(r.state).toEqual({ step: "not_member", orgs });
  });

  it("an unknown code is shown as unavailable", async () => {
    const steps = new FakeSteps().on("password", no(400, "SOMETHING_NEW"));
    expect(
      (await machine(steps).submitPassword("ann@acme.test", PASSWORD)).error,
    ).toBe("unavailable");
  });
});

describe("forgot password", () => {
  it("asks for a code, then sets the password with it", async () => {
    const steps = new FakeSteps()
      .on("forgot", ok({ step: "forgot_code" }))
      .on(
        "forgot/confirm",
        no(400, "code_mismatch"),
        ok({ step: "password", notice: "password_reset" }),
      );
    const m = machine(steps);
    expect((await m.startForgot("Ann@Acme.test")).state).toEqual({
      step: "forgot_code",
    });
    expect((await m.confirmForgot("11111111", NEW_PASSWORD)).error).toBe(
      "code_mismatch",
    );
    expect((await m.confirmForgot(" 22222222 ", NEW_PASSWORD)).state).toEqual({
      step: "password",
      notice: "password_reset",
    });
    expect(steps.calls[0]?.body).toEqual({ username: "ann@acme.test" });
    expect(steps.calls[2]?.body).toEqual({
      username: "ann@acme.test",
      code: "22222222",
      password: NEW_PASSWORD,
    });
  });

  it("a throttle stays on the password page; confirm needs the code step", async () => {
    const steps = new FakeSteps().on("forgot", no(429, "rate_limited"));
    const m = machine(steps);
    expect(await m.startForgot("ann@acme.test")).toEqual({
      state: { step: "password" },
      error: "rate_limited",
    });
    expect((await m.confirmForgot("1", "x")).error).toBe("session_expired");
  });

  it("back to the password forgets the reset", async () => {
    const steps = new FakeSteps().on("forgot", ok({ step: "forgot_code" }));
    const m = machine(steps);
    await m.startForgot("ann@acme.test");
    expect(m.backToPassword().state).toEqual({ step: "password" });
    expect((await m.confirmForgot("1", "x")).error).toBe("session_expired");
  });
});

describe("the answer codes the page knows", () => {
  it("is exactly this list (a new backend code must be added here and given a message)", () => {
    expect([...STEP_ERROR_CODES]).toEqual([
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
      "sign_in_blocked",
      "authenticator_name_unavailable",
      "revoke_failed",
      "reload",
      "unavailable",
    ]);
  });

  it("logs an unknown code by name and shows unavailable", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const m = machine(
      new FakeSteps().on("password", no(418, "brand_new_code")),
    );
    const out = await m.submitPassword("Ann@Acme.test", PASSWORD);
    expect(out.error).toBe("unavailable");
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('"brand_new_code"'),
    );
    warn.mockRestore();
  });
});

describe("R1: the emailed-code answer (SDK #853)", () => {
  const answer = async (body: Record<string, unknown>) => {
    const steps = new FakeSteps().on("password", ok(body));
    return machine(steps).submitPassword("ann@acme.test", PASSWORD);
  };

  it("a working code: code_sent true with when it was sent and when a new one may be asked", async () => {
    expect((await answer(EMAIL_CODE)).state).toEqual({
      step: "admin_email_code",
      codeSent: true,
      codeSentAt: SENT_AT,
      newCodeAfter: NEW_AFTER,
    });
  });

  it("no working code: code_sent false, with no code_sent_at", async () => {
    const r = await answer({
      step: "admin_email_code",
      code_sent: false,
      new_code_after: NEW_AFTER,
    });
    expect(r.error).toBeUndefined();
    expect(r.state).toEqual({
      step: "admin_email_code",
      codeSent: false,
      newCodeAfter: NEW_AFTER,
    });
  });

  it.each([
    [
      "code_sent missing",
      { step: "admin_email_code", new_code_after: NEW_AFTER },
    ],
    ["code_sent not a boolean", { ...EMAIL_CODE, code_sent: "yes" }],
    [
      "new_code_after missing",
      { step: "admin_email_code", code_sent: true, code_sent_at: SENT_AT },
    ],
    ["new_code_after not an integer", { ...EMAIL_CODE, new_code_after: 1.5 }],
    [
      "new_code_after a string",
      { ...EMAIL_CODE, new_code_after: String(NEW_AFTER) },
    ],
    [
      "code_sent true without code_sent_at",
      { step: "admin_email_code", code_sent: true, new_code_after: NEW_AFTER },
    ],
    ["code_sent_at not an integer", { ...EMAIL_CODE, code_sent_at: "now" }],
    [
      "code_sent false WITH a code_sent_at",
      { ...EMAIL_CODE, code_sent: false },
    ],
  ])(
    "refuses a malformed answer (%s) by name, and stays put",
    async (_why, body) => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      const r = await answer(body);
      expect(r.error).toBe("unavailable");
      expect(r.state).toEqual({ step: "password" });
      expect(String(warn.mock.calls[0]?.[0])).toContain("admin_email_code");
      warn.mockRestore();
    },
  );

  it("the earlier code is sent again in a new window: the machine ties no code to this tab", async () => {
    const steps = new FakeSteps()
      .on("password", ok(EMAIL_CODE))
      .on("admin-email", ok({ step: "done", next: "/home" }));
    const m = machine(steps);
    await m.submitPassword("ann@acme.test", PASSWORD);
    await m.submitAdminEmailCode(CODE);
    expect(steps.calls[1].body).toEqual({ code: CODE });
  });
});
