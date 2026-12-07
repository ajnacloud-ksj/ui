import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import {
  fakeAuthenticatorSecret,
  fakeOneTimeCode,
  fakeOtpauthUri,
  fakePassword,
} from "../testing/fakes";
import type { AuthConfig } from "./http";
import type { SignInMachine, SignInState, StepResult } from "./machine";
import { noticeFromReason, refusalFromError, SignInPage } from "./sign-in-page";

// Credential-shaped values are generated at run time, never written here (testing/fakes.ts).
const PASSWORD = fakePassword();

const CONFIG: AuthConfig = {
  doorZone: "example.test",
  apiBase: "",
  forgotPassword: true,
  mfaMode: "ON",
  orgSlug: "acme",
  passwordPolicy: {
    minLength: 8,
    requireUpper: true,
    requireLower: true,
    requireDigit: true,
    requireSymbol: false,
  },
  branding: {
    displayName: "Acme",
    appDisplayName: "Plant Manager",
    logoUrl: null,
    primaryColor: null,
  },
  collector: null,
  bundleVersion: "test",
};

/** A scripted machine: each method returns the next queued result. */
function fakeMachine(initial: SignInState = { step: "password" }) {
  let state = initial;
  const queue: StepResult[] = [];
  const answer = vi.fn(async (): Promise<StepResult> => {
    const next = queue.shift() ?? { state };
    state = next.state;
    return next;
  });
  const machine: SignInMachine = {
    get state() {
      return state;
    },
    submitPassword: answer,
    submitTotp: answer,
    submitMfaSetupCode: answer,
    submitAdminEmailCode: answer,
    submitNewPassword: answer,
    startForgot: answer,
    confirmForgot: answer,
    backToPassword: vi.fn(() => {
      state = { step: "password" };
      return { state };
    }),
  };
  return { machine, queue: (r: StepResult) => queue.push(r), answer };
}

function renderPage(initial?: SignInState, config: AuthConfig = CONFIG) {
  const fake = fakeMachine(initial);
  const onDone = vi.fn();
  const view = render(
    <SignInPage config={config} machine={fake.machine} onDone={onDone} />,
  );
  return { ...fake, onDone, user: userEvent.setup(), unmount: view.unmount };
}

describe("password step", () => {
  it("submits the login ID and password to the machine", async () => {
    const { user, machine } = renderPage();
    await user.type(screen.getByTestId("signin-email"), "ravi@example.com");
    await user.type(screen.getByTestId("signin-password"), PASSWORD);
    await user.click(screen.getByTestId("signin-submit"));
    expect(machine.submitPassword).toHaveBeenCalledWith(
      "ravi@example.com",
      PASSWORD,
    );
  });

  it("shows one plain message for a failed sign-in", async () => {
    const { user, queue } = renderPage();
    queue({ state: { step: "password" }, error: "invalid_credentials" });
    await user.type(screen.getByTestId("signin-email"), "x@example.com");
    await user.type(screen.getByTestId("signin-password"), "nope-nope-1");
    await user.click(screen.getByTestId("signin-submit"));
    expect((await screen.findByTestId("signin-error")).textContent).toContain(
      "The email, Login ID or password is not correct. If you must reset your password, use Forgot password.",
    );
  });

  it("tells a person whose authenticator was reset to ask the administrator", async () => {
    const { user, queue } = renderPage();
    queue({ state: { step: "password" }, error: "mfa_reset_required" });
    await user.type(screen.getByTestId("signin-email"), "x@example.com");
    await user.type(screen.getByTestId("signin-password"), PASSWORD);
    await user.click(screen.getByTestId("signin-submit"));
    expect((await screen.findByTestId("signin-error")).textContent).toMatch(
      /authenticator.*administrator/,
    );
  });

  it("does not submit an empty form", async () => {
    const { user, machine } = renderPage();
    await user.click(screen.getByTestId("signin-submit"));
    expect(machine.submitPassword).not.toHaveBeenCalled();
    expect(screen.getByTestId("signin-error").textContent).toContain(
      "Enter your email or your Login ID, and your password.",
    );
  });

  it("hides Forgot password when the config turns it off", () => {
    renderPage(undefined, { ...CONFIG, forgotPassword: false });
    expect(screen.queryByTestId("signin-forgot")).toBeNull();
  });

  it("confirms a password reset", () => {
    renderPage({ step: "password", notice: "password_reset" });
    expect(screen.getByTestId("signin-notice").textContent).toContain(
      "Your password is changed. Sign in with the new one.",
    );
  });
});

describe("branding", () => {
  it("shows the org, the app, the org slug and the Ajna mark that branding cannot change", () => {
    renderPage();
    expect(screen.getByTestId("signin-org").textContent).toBe(
      "Organisation: Acme",
    );
    expect(screen.getByText("Plant Manager")).toBeTruthy();
    expect(screen.getByTestId("signin-secured").textContent).toContain(
      "Secured by Ajna · acme",
    );
  });

  it("shows a logo only from an https URL, with the org name as its text", () => {
    renderPage(undefined, {
      ...CONFIG,
      branding: {
        ...CONFIG.branding,
        logoUrl: "https://static.example.test/a.png",
      },
    });
    expect(screen.getByRole("img", { name: "Acme" }).getAttribute("src")).toBe(
      "https://static.example.test/a.png",
    );
  });

  it("renders a display name as text, never as HTML", () => {
    renderPage(undefined, {
      ...CONFIG,
      branding: { ...CONFIG.branding, displayName: "<b>Evil</b>" },
    });
    expect(screen.getByTestId("signin-org").textContent).toBe(
      "Organisation: <b>Evil</b>",
    );
    expect(document.querySelector("b")).toBeNull();
  });
});

describe("the app being signed in to (ajna-cloud-sdk#817)", () => {
  it.each(["request_required", "door_unknown", "flow_mismatch"])(
    "names the sign-in host's %s as text a person can act on",
    async (code) => {
      const { user, queue } = renderPage();
      queue({
        state: { step: "password" },
        error: code as NonNullable<StepResult["error"]>,
      });
      await user.type(screen.getByTestId("signin-email"), "ann@acme.test");
      await user.type(screen.getByTestId("signin-password"), PASSWORD);
      await user.click(screen.getByTestId("signin-submit"));
      expect((await screen.findByTestId("signin-error")).textContent).toContain(
        "Start again from the app",
      );
    },
  );

  it("titles the sign-in with the app's name, and the button stays Sign in", () => {
    renderPage();
    expect(
      screen.getByRole("heading", { name: "Sign in to Plant Manager" }),
    ).toBeTruthy();
    // A string name matches the whole accessible name ("Sign in", not "Sign in to …").
    expect(screen.getByRole("button", { name: "Sign in" })).toBeTruthy();
  });

  it("without an app the title is just Sign in", () => {
    renderPage(undefined, {
      ...CONFIG,
      branding: { ...CONFIG.branding, appDisplayName: null },
    });
    expect(screen.getByRole("heading", { name: "Sign in" })).toBeTruthy();
  });

  it("shows the app's logo, named by the app, and still the org's name as text", () => {
    renderPage(undefined, {
      ...CONFIG,
      branding: {
        ...CONFIG.branding,
        logoUrl: "https://static.example.test/org.png",
        appLogoUrl: "https://static.example.test/plant.png",
      },
    });
    const logo = screen.getByRole("img", { name: "Plant Manager" });
    expect(logo.getAttribute("src")).toBe(
      "https://static.example.test/plant.png",
    );
    expect(screen.queryByRole("img", { name: "Acme" })).toBeNull();
    expect(screen.getByTestId("signin-org").textContent).toBe(
      "Organisation: Acme",
    );
  });
});

describe("platform host (no org)", () => {
  it("names the app being signed into, without the organisation label or a repeat", () => {
    renderPage(undefined, {
      ...CONFIG,
      orgSlug: null,
      branding: {
        ...CONFIG.branding,
        displayName: "Ajna Cockpit",
        appDisplayName: "Ajna Cockpit",
      },
    });
    expect(screen.getByTestId("signin-org").textContent).toBe("Ajna Cockpit");
    expect(screen.getAllByText("Ajna Cockpit")).toHaveLength(1);
  });

  it("treats an undefined org like no org (a host that builds its own config)", () => {
    renderPage(undefined, {
      ...CONFIG,
      orgSlug: undefined as unknown as null,
      branding: { ...CONFIG.branding, displayName: "Ajna Cockpit" },
    });
    expect(screen.getByTestId("signin-org").textContent).toBe("Ajna Cockpit");
  });
});

describe("TOTP step", () => {
  it("asks for the six-digit code and sends it", async () => {
    const code = fakeOneTimeCode();
    const { user, machine } = renderPage({ step: "totp" });
    const field = screen.getByTestId("signin-totp");
    const first = field.querySelector("input")!;
    await user.click(first);
    await user.keyboard(code);
    await user.click(screen.getByTestId("signin-submit"));
    expect(machine.submitTotp).toHaveBeenCalledWith(code);
  });
});

describe("R1: an admin with no authenticator", () => {
  it("asks for the emailed code and sends it", async () => {
    const code = fakeOneTimeCode();
    const { user, machine } = renderPage({ step: "admin_email_code" });
    expect(
      screen.getByText(/We sent a 6-digit code to your email/),
    ).toBeTruthy();
    const first = screen.getByTestId("signin-totp").querySelector("input")!;
    await user.click(first);
    await user.keyboard(code);
    await user.click(screen.getByTestId("signin-submit"));
    expect(machine.submitAdminEmailCode).toHaveBeenCalledWith(code);
  });
});

describe("MFA setup", () => {
  it("shows a QR code and the secret as text", () => {
    const secret = fakeAuthenticatorSecret();
    renderPage({
      step: "mfa_setup",
      otpauthUri: fakeOtpauthUri(secret),
      secret,
    });
    expect(
      screen.getByTestId("signin-mfa-qr").querySelector("svg"),
    ).not.toBeNull();
    expect(screen.getByText(secret)).toBeTruthy();
  });
});

describe("first sign-in (new password)", () => {
  it("refuses two different passwords without calling the machine", async () => {
    const { user, machine } = renderPage({ step: "new_password" });
    await user.type(screen.getByTestId("signin-new-password"), fakePassword());
    await user.type(
      screen.getByTestId("signin-new-password-again"),
      fakePassword(),
    );
    await user.click(screen.getByTestId("signin-submit"));
    expect(machine.submitNewPassword).not.toHaveBeenCalled();
    expect(screen.getByTestId("signin-error").textContent).toContain(
      "The two passwords are not the same.",
    );
  });

  it("shows the backend's password rules", () => {
    renderPage({ step: "new_password" });
    expect(screen.getByText(/at least 8 characters/)).toBeTruthy();
  });

  it("shows no invented rule when the backend cannot read them", () => {
    renderPage({ step: "new_password" }, { ...CONFIG, passwordPolicy: null });
    expect(screen.queryByText(/at least/)).toBeNull();
    expect(screen.getByText(/meets your organisation's rules/)).toBeTruthy();
  });
});

describe("forgot password", () => {
  it("asks for the email, then the code and the new password", async () => {
    const { user, machine, queue } = renderPage();
    await user.click(screen.getByTestId("signin-forgot"));
    queue({ state: { step: "forgot_code" } });
    await user.type(screen.getByTestId("signin-email"), "ravi@example.com");
    await user.click(screen.getByTestId("signin-submit"));
    expect(machine.startForgot).toHaveBeenCalledWith("ravi@example.com");
    expect(
      await screen.findByText(/If the account exists, we sent a code/),
    ).toBeTruthy();
  });
});

describe("not a member of this org", () => {
  it("lists the person's own orgs as links to their doors", () => {
    renderPage({
      step: "not_member",
      orgs: [
        {
          slug: "beta",
          display_name: "Beta",
          door: "https://beta.example.test/",
        },
      ],
    });
    expect(screen.getByText(/You are not a member of Acme/)).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "Beta" }).getAttribute("href"),
    ).toBe("https://beta.example.test/");
  });
});

describe("done", () => {
  it("hands the next address to the host once", async () => {
    const { user, queue, onDone } = renderPage();
    queue({
      state: { step: "done", next: "/v1/oidc/authorize/continue?request=r1" },
    });
    await user.type(screen.getByTestId("signin-email"), "ravi@example.com");
    await user.type(screen.getByTestId("signin-password"), PASSWORD);
    await user.click(screen.getByTestId("signin-submit"));
    await waitFor(() =>
      expect(onDone).toHaveBeenCalledWith(
        "/v1/oidc/authorize/continue?request=r1",
      ),
    );
    expect(onDone).toHaveBeenCalledTimes(1);
  });
});

describe("secrets never reach the page or the console", () => {
  const LEVELS = ["log", "info", "warn", "error", "debug"] as const;

  function consoleText(spies: ReturnType<typeof vi.spyOn>[]): string {
    return spies
      .flatMap((spy) => spy.mock.calls)
      .flat()
      .map(String)
      .join(" ");
  }

  it("logs no password, no one-time code and no authenticator secret", async () => {
    const code = fakeOneTimeCode();
    const secret = fakeAuthenticatorSecret();
    const spies = LEVELS.map((level) => vi.spyOn(console, level));
    try {
      // The password step.
      const first = renderPage();
      await first.user.type(
        screen.getByTestId("signin-email"),
        "ravi@example.com",
      );
      await first.user.type(screen.getByTestId("signin-password"), PASSWORD);
      await first.user.click(screen.getByTestId("signin-submit"));
      first.unmount();
      // The one-time code step.
      const second = renderPage({ step: "totp" });
      await second.user.click(
        screen.getByTestId("signin-totp").querySelector("input")!,
      );
      await second.user.keyboard(code);
      await second.user.click(screen.getByTestId("signin-submit"));
      expect(second.machine.submitTotp).toHaveBeenCalledWith(code);
      second.unmount();
      // The authenticator set-up step shows its secret on the page, never in the console.
      renderPage({
        step: "mfa_setup",
        otpauthUri: fakeOtpauthUri(secret),
        secret,
      });
      expect(screen.getByText(secret)).toBeTruthy();
      const all = consoleText(spies);
      for (const value of [PASSWORD, code, secret])
        expect(all).not.toContain(value);
    } finally {
      spies.forEach((spy) => spy.mockRestore());
    }
  });
});

describe("the default machine (no machine prop)", () => {
  const REQUEST_ID = "req_" + "a1B2c3D4e5F6g7H8";

  async function signInWith(request: string | null) {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(
        new Response(JSON.stringify({ step: "totp" }), { status: 200 }),
      );
    try {
      render(
        <SignInPage
          config={{ ...CONFIG, apiBase: "/api" }}
          request={request}
          onDone={vi.fn()}
        />,
      );
      const user = userEvent.setup();
      await user.type(screen.getByTestId("signin-email"), "ann@acme.test");
      await user.type(screen.getByTestId("signin-password"), PASSWORD);
      await user.click(screen.getByTestId("signin-submit"));
      await waitFor(() => expect(fetchSpy).toHaveBeenCalled());
      const [url, init] = fetchSpy.mock.calls[0] ?? [];
      return { url: String(url), init, body: JSON.parse(String(init?.body)) };
    } finally {
      fetchSpy.mockRestore();
    }
  }

  it("posts the password step to the host's route with the pending request", async () => {
    const { url, init, body } = await signInWith(REQUEST_ID);
    expect(url).toBe("/api/v1/auth/signin/password");
    expect(init?.method).toBe("POST");
    expect(body.request).toBe(REQUEST_ID);
  });

  it("sends no request when the page continues none", async () => {
    const { body } = await signInWith(null);
    expect(body).not.toHaveProperty("request");
  });
});

describe("review fixes (plant-ea, ui#1)", () => {
  it("M5: labels the name as the organisation's name", () => {
    renderPage();
    expect(screen.getByTestId("signin-org").textContent).toBe(
      "Organisation: Acme",
    );
  });

  it("LOW: loads the logo without a referrer", () => {
    renderPage(undefined, {
      ...CONFIG,
      branding: {
        ...CONFIG.branding,
        logoUrl: "https://static.example.test/a.png",
      },
    });
    expect(
      screen.getByRole("img", { name: "Acme" }).getAttribute("referrerpolicy"),
    ).toBe("no-referrer");
  });
});

describe("notice (spec J2: ?reason=idle | signed_out)", () => {
  function renderWithNotice(
    notice: "idle" | "signed_out" | null,
    initial?: SignInState,
  ) {
    const fake = fakeMachine(initial);
    render(
      <SignInPage
        config={CONFIG}
        machine={fake.machine}
        onDone={vi.fn()}
        notice={notice}
      />,
    );
  }

  it("explains an idle sign-out", () => {
    renderWithNotice("idle");
    expect(screen.getByTestId("signin-notice").textContent).toContain(
      "You were signed out because you were inactive. Sign in again to continue.",
    );
  });

  it("confirms a sign-out", () => {
    renderWithNotice("signed_out");
    expect(screen.getByTestId("signin-notice").textContent).toContain(
      "You are signed out.",
    );
  });

  it("shows no notice without a reason", () => {
    renderWithNotice(null);
    expect(screen.queryByTestId("signin-notice")).toBeNull();
  });

  it("shows the notice on the password step only", () => {
    renderWithNotice("idle", { step: "totp" });
    expect(screen.queryByTestId("signin-notice")).toBeNull();
  });
});

describe("noticeFromReason", () => {
  it.each([
    ["idle", "idle"],
    ["signed_out", "signed_out"],
    ["IDLE", null],
    ["<script>", null],
    ["", null],
    [null, null],
  ] as const)("maps %j to %j by literal match only", (reason, expected) => {
    expect(noticeFromReason(reason)).toBe(expected);
  });
});

describe("a new machine", () => {
  it("starts from the new machine's state, not the old one's", () => {
    const first = fakeMachine({ step: "totp" });
    const onDone = vi.fn();
    const { rerender } = render(
      <SignInPage config={CONFIG} machine={first.machine} onDone={onDone} />,
    );
    expect(screen.getByTestId("signin-totp")).toBeTruthy();
    const second = fakeMachine({ step: "password" });
    rerender(
      <SignInPage config={CONFIG} machine={second.machine} onDone={onDone} />,
    );
    expect(screen.queryByTestId("signin-totp")).toBeNull();
    expect(screen.getByTestId("signin-password")).toBeTruthy();
  });
});

describe("the provider risk script", () => {
  it("a throwing collector never breaks the sign-in", async () => {
    const g = globalThis as { AmazonCognitoAdvancedSecurityData?: unknown };
    g.AmazonCognitoAdvancedSecurityData = {
      getData: () => {
        throw new Error("collector broke");
      },
    };
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(
        new Response(JSON.stringify({ step: "totp" }), { status: 200 }),
      );
    try {
      render(
        <SignInPage
          config={{
            ...CONFIG,
            collector: {
              url: "https://amazon-cognito-assets.ap-south-1.amazoncognito.com/amazon-cognito-advanced-security-data.min.js",
              poolId: "ap-south-1_TESTPOOL0",
              clientId: "abc123",
            },
          }}
          onDone={vi.fn()}
        />,
      );
      const user = userEvent.setup();
      await user.type(screen.getByTestId("signin-email"), "ann@acme.test");
      await user.type(screen.getByTestId("signin-password"), PASSWORD);
      await user.click(screen.getByTestId("signin-submit"));
      await waitFor(() => expect(fetchSpy).toHaveBeenCalled());
      const body = JSON.parse(String(fetchSpy.mock.calls[0]?.[1]?.body));
      expect(body).not.toHaveProperty("user_context_data");
      expect(await screen.findByTestId("signin-totp")).toBeTruthy();
    } finally {
      fetchSpy.mockRestore();
      delete g.AmazonCognitoAdvancedSecurityData;
    }
  });
});

// ── an app-level refusal at the continue (?error=, roles E2E rehearsal 3) ─────────────────────

describe("refusalFromError", () => {
  it("accepts only the named codes, as exact literals", () => {
    expect(refusalFromError("NOT_A_MEMBER")).toBe("NOT_A_MEMBER");
    expect(refusalFromError("MEMBERSHIP_SUSPENDED")).toBe(
      "MEMBERSHIP_SUSPENDED",
    );
    for (const raw of [
      null,
      undefined,
      "",
      "access_denied",
      "not_a_member",
      "NOT_A_MEMBER ",
    ])
      expect(refusalFromError(raw)).toBeNull();
  });
});

describe("SignInPage with a refusal", () => {
  it("names a suspension, offers the person's apps and account, and shows no form", () => {
    render(
      <SignInPage
        config={CONFIG}
        onDone={vi.fn()}
        machine={fakeMachine().machine}
        refusal="MEMBERSHIP_SUSPENDED"
        appsHref="/"
        accountHref="/account"
      />,
    );
    const refusal = screen.getByTestId("signin-refusal");
    expect(refusal.getAttribute("data-code")).toBe("MEMBERSHIP_SUSPENDED");
    expect(
      screen.getByRole("heading", { name: "Your access is suspended" }),
    ).toBeTruthy();
    expect(refusal.textContent).toContain(
      "Your access to this app in Acme is suspended.",
    );
    expect(
      screen.getByRole("link", { name: "Your apps" }).getAttribute("href"),
    ).toBe("/");
    expect(
      screen.getByRole("link", { name: "My account" }).getAttribute("href"),
    ).toBe("/account");
    expect(screen.queryByTestId("signin-email")).toBeNull();
    expect(screen.queryByTestId("signin-submit")).toBeNull();
  });

  it("names a missing app membership", () => {
    render(
      <SignInPage
        config={CONFIG}
        onDone={vi.fn()}
        machine={fakeMachine().machine}
        refusal="NOT_A_MEMBER"
      />,
    );
    expect(screen.getByTestId("signin-refusal").getAttribute("data-code")).toBe(
      "NOT_A_MEMBER",
    );
    expect(
      screen.getByRole("heading", { name: "No access to this app" }),
    ).toBeTruthy();
    expect(screen.getByTestId("signin-refusal").textContent).toContain(
      "You do not have access to this app in Acme.",
    );
    // Without hrefs from the host, no link is invented.
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("without a refusal, the form shows as before", () => {
    render(
      <SignInPage
        config={CONFIG}
        onDone={vi.fn()}
        machine={fakeMachine().machine}
      />,
    );
    expect(screen.queryByTestId("signin-refusal")).toBeNull();
    expect(screen.getByTestId("signin-email")).toBeTruthy();
  });
});
