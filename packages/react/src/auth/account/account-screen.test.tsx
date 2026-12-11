import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import {
  fakeAuthenticatorSecret,
  fakeOneTimeCode,
  fakeOtpauthUri,
  fakePassword,
} from "../testing/fakes";
import { type AccountApi, AccountError } from "./account-api";
import type { Profile } from "./account-contract";
import { AccountScreen } from "./account-screen";

const POLICY = {
  minLength: 12,
  requireUpper: true,
  requireLower: true,
  requireDigit: true,
  requireSymbol: false,
};
const PROFILE: Profile = {
  user_id: "sub-ana",
  email: "ana@example.test",
  name: "Ana",
  has_authenticator: true,
};

function fakeApi(profile: Profile | Error = PROFILE): AccountApi {
  const secret = fakeAuthenticatorSecret();
  return {
    profile: vi.fn(async () => {
      if (profile instanceof Error) throw profile;
      return profile;
    }),
    updateName: vi.fn(async () => undefined),
    changePassword: vi.fn(async () => undefined),
    beginAuthenticator: vi.fn(async () => ({
      otpauth_uri: fakeOtpauthUri(secret),
      secret,
    })),
    verifyAuthenticator: vi.fn(async () => undefined),
    sessions: vi.fn(async () => [
      {
        id: "s1",
        device: "Mac",
        browser: "Safari",
        started_at: "2026-12-04T08:00:00Z",
        last_seen_at: "2026-12-04T09:00:00Z",
        place: "Pune, India",
        current: true,
      },
      {
        id: "s2",
        device: "Phone",
        browser: "Chrome",
        started_at: "2026-12-01T08:00:00Z",
        last_seen_at: "2026-12-02T09:00:00Z",
        place: "Mumbai, India",
        current: false,
      },
    ]),
    endSession: vi.fn(async () => undefined),
    signOutEverywhere: vi.fn(async () => undefined),
    memberships: vi.fn(async () => [
      {
        scope: "org:acme",
        kind: "org" as const,
        org: "acme",
        app_ns: null,
        role_name: "admin",
        label: "Acme",
      },
      {
        scope: "app:acme:gone",
        kind: "app" as const,
        org: "acme",
        app_ns: "gone",
        role_name: "viewer",
        label: null,
      },
    ]),
  };
}

async function show(api: AccountApi, props: object = {}) {
  render(<AccountScreen api={api} passwordPolicy={POLICY} {...props} />);
  await waitFor(() =>
    expect(screen.queryByText("Loading your account…")).toBeNull(),
  );
}
const byId = (id: string) => screen.queryByTestId(id);
const field = (id: string) => screen.getByTestId(id) as HTMLInputElement;
async function typeCode(testId: string, code: string) {
  await userEvent.click(screen.getByTestId(testId).querySelector("input")!);
  await userEvent.keyboard(code);
}
async function confirm() {
  await userEvent.click(await screen.findByTestId("account-confirm-ok"));
}

describe("profile", () => {
  it("shows the email read-only and saves a new name", async () => {
    const api = fakeApi();
    await show(api);
    expect(byId("account-email")?.textContent).toBe("ana@example.test");
    await userEvent.clear(field("account-name"));
    await userEvent.type(field("account-name"), "Ana Rao");
    await userEvent.click(screen.getByTestId("account-name-save"));
    expect(api.updateName).toHaveBeenCalledWith("Ana Rao");
    expect(await screen.findByTestId("account-name-done")).toBeTruthy();
  });

  it("does not offer to save a name over 256 characters", async () => {
    await show(fakeApi());
    await userEvent.clear(field("account-name"));
    await userEvent.click(field("account-name"));
    await userEvent.paste("x".repeat(257));
    expect(
      (screen.getByTestId("account-name-save") as HTMLButtonElement).disabled,
    ).toBe(true);
  });
});

describe("password", () => {
  it("shows the rule, names what a new password misses, and blocks the save", async () => {
    await show(fakeApi());
    await userEvent.click(screen.getByTestId("account-password-open"));
    expect(byId("account-password-rule")?.textContent).toContain(
      "at least 12 characters",
    );
    await userEvent.type(field("account-password-new"), "a".repeat(5));
    expect(byId("account-password-misses")?.textContent).toContain(
      "an upper-case letter",
    );
    expect(
      (screen.getByTestId("account-password-save") as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });

  it("sends the current and the new password", async () => {
    const api = fakeApi();
    const [current, proposed] = [fakePassword(), fakePassword()];
    await show(api);
    await userEvent.click(screen.getByTestId("account-password-open"));
    await userEvent.type(field("account-password-current"), current);
    await userEvent.type(field("account-password-new"), proposed);
    await userEvent.type(field("account-password-repeat"), proposed);
    await userEvent.click(screen.getByTestId("account-password-save"));
    expect(api.changePassword).toHaveBeenCalledWith(current, proposed);
  });

  it("refuses two different new passwords before sending", async () => {
    const api = fakeApi();
    await show(api);
    await userEvent.click(screen.getByTestId("account-password-open"));
    await userEvent.type(field("account-password-current"), fakePassword());
    await userEvent.type(field("account-password-new"), fakePassword());
    await userEvent.type(field("account-password-repeat"), fakePassword());
    await userEvent.click(screen.getByTestId("account-password-save"));
    expect(api.changePassword).not.toHaveBeenCalled();
    expect(byId("account-password-error")?.textContent).toContain(
      "not the same",
    );
  });

  it.each([
    ["wrong_password", "current password is not correct"],
    ["invalid_password", "did not accept the new password"],
  ] as const)(
    "shows %s as its own sentence and clears every field",
    async (code, words) => {
      const api = fakeApi();
      vi.mocked(api.changePassword).mockRejectedValueOnce(
        new AccountError(code, 400),
      );
      const proposed = fakePassword();
      await show(api);
      await userEvent.click(screen.getByTestId("account-password-open"));
      await userEvent.type(field("account-password-current"), fakePassword());
      await userEvent.type(field("account-password-new"), proposed);
      await userEvent.type(field("account-password-repeat"), proposed);
      await userEvent.click(screen.getByTestId("account-password-save"));
      expect(
        (await screen.findByTestId("account-password-error")).textContent,
      ).toContain(words);
      for (const id of [
        "account-password-current",
        "account-password-new",
        "account-password-repeat",
      ])
        expect(field(id).value, id).toBe("");
    },
  );
});

describe("authenticator (step-up = a sign-in within the hour)", () => {
  it("adds one after the password re-proof (no current code), then verifies the code", async () => {
    const api = fakeApi({ ...PROFILE, has_authenticator: false });
    const [password, code] = [fakePassword(), fakeOneTimeCode()];
    await show(api);
    await userEvent.click(screen.getByTestId("account-authenticator-open"));
    expect(byId("account-authenticator-begin")?.textContent).toBe("Continue");
    expect(byId("account-authenticator-current-code")).toBeNull();
    await userEvent.type(field("account-authenticator-password"), password);
    await userEvent.click(screen.getByTestId("account-authenticator-begin"));
    expect(api.beginAuthenticator).toHaveBeenCalledWith({ password });
    expect(await screen.findByTestId("account-authenticator-qr")).toBeTruthy();
    await typeCode("account-authenticator-code", code);
    await userEvent.click(screen.getByTestId("account-authenticator-verify"));
    expect(api.verifyAuthenticator).toHaveBeenCalledWith(code);
    expect(
      (await screen.findByTestId("account-authenticator-done")).textContent,
    ).toContain("email");
  });

  it("replaces with the password AND the current code, after a confirmation, and offers no removal", async () => {
    const api = fakeApi();
    const [password, code] = [fakePassword(), fakeOneTimeCode()];
    await show(api);
    await userEvent.click(screen.getByTestId("account-authenticator-open"));
    await userEvent.type(field("account-authenticator-password"), password);
    await typeCode("account-authenticator-current-code", code);
    await userEvent.click(screen.getByTestId("account-authenticator-begin"));
    expect(api.beginAuthenticator).not.toHaveBeenCalled();
    await confirm();
    expect(api.beginAuthenticator).toHaveBeenCalledWith({ password, code });
    expect(screen.queryByRole("button", { name: /remove/i })).toBeNull();
  });

  it("shows reauth (an old sign-in) as its own sentence", async () => {
    const api = fakeApi({ ...PROFILE, has_authenticator: false });
    vi.mocked(api.beginAuthenticator).mockRejectedValueOnce(
      new AccountError("reauth", 403),
    );
    await show(api);
    await userEvent.click(screen.getByTestId("account-authenticator-open"));
    await userEvent.type(
      field("account-authenticator-password"),
      fakePassword(),
    );
    await userEvent.click(screen.getByTestId("account-authenticator-begin"));
    expect(
      (await screen.findByTestId("account-authenticator-error")).textContent,
    ).toContain("Sign in again");
  });

  it("shows a wrong password as its own sentence and clears the typed password", async () => {
    const api = fakeApi({ ...PROFILE, has_authenticator: false });
    vi.mocked(api.beginAuthenticator).mockRejectedValueOnce(
      new AccountError("wrong_password", 400),
    );
    await show(api);
    await userEvent.click(screen.getByTestId("account-authenticator-open"));
    await userEvent.type(
      field("account-authenticator-password"),
      fakePassword(),
    );
    await userEvent.click(screen.getByTestId("account-authenticator-begin"));
    expect(
      (await screen.findByTestId("account-authenticator-error")).textContent,
    ).toContain("current password is not correct");
    expect(field("account-authenticator-password").value).toBe("");
  });

  async function reachSetup(api: AccountApi) {
    await show(api);
    await userEvent.click(screen.getByTestId("account-authenticator-open"));
    await userEvent.type(
      field("account-authenticator-password"),
      fakePassword(),
    );
    await userEvent.click(screen.getByTestId("account-authenticator-begin"));
    await screen.findByTestId("account-authenticator-qr");
  }

  it("lets the person type a wrong code again (code_mismatch)", async () => {
    const api = fakeApi({ ...PROFILE, has_authenticator: false });
    vi.mocked(api.verifyAuthenticator).mockRejectedValueOnce(
      new AccountError("code_mismatch", 400),
    );
    await reachSetup(api);
    await typeCode("account-authenticator-code", fakeOneTimeCode());
    await userEvent.click(screen.getByTestId("account-authenticator-verify"));
    expect(
      (await screen.findByTestId("account-authenticator-error")).textContent,
    ).toContain("code is not correct");
    expect(byId("account-authenticator-qr")).not.toBeNull();
  });

  it("ends the set-up on any other refusal: the secret leaves the page", async () => {
    const api = fakeApi({ ...PROFILE, has_authenticator: false });
    vi.mocked(api.verifyAuthenticator).mockRejectedValueOnce(
      new AccountError("not_supported", 409),
    );
    await reachSetup(api);
    await typeCode("account-authenticator-code", fakeOneTimeCode());
    await userEvent.click(screen.getByTestId("account-authenticator-verify"));
    expect(
      (await screen.findByTestId("account-authenticator-error")).textContent,
    ).toContain("sign-in provider manages this");
    expect(byId("account-authenticator-qr")).toBeNull();
  });

  it("cancels a set-up", async () => {
    await reachSetup(fakeApi({ ...PROFILE, has_authenticator: false }));
    await userEvent.click(screen.getByTestId("account-authenticator-cancel"));
    expect(byId("account-authenticator-qr")).toBeNull();
    expect(byId("account-authenticator-begin")).not.toBeNull();
  });
});

describe("sessions and memberships", () => {
  it("lists the sessions, marks this one, and ends another after a confirmation", async () => {
    const api = fakeApi();
    await show(api);
    await screen.findByTestId("account-session-s2");
    expect(byId("account-session-s1")?.textContent).toContain("This session");
    expect(byId("account-session-s1-end")).toBeNull();
    await userEvent.click(screen.getByTestId("account-session-s2-end"));
    expect(api.endSession).not.toHaveBeenCalled();
    await confirm();
    expect(api.endSession).toHaveBeenCalledWith("s2");
  });

  it("keeps Sign out everywhere and the rest of the screen when the session list is not served", async () => {
    const api = fakeApi();
    vi.mocked(api.sessions).mockRejectedValueOnce(
      new AccountError("unexpected", 404, "HTTP 404"),
    );
    await show(api, { onSignedOutEverywhere: vi.fn() });
    expect(
      (await screen.findByTestId("account-sessions-unavailable")).textContent,
    ).toContain("not available");
    expect(byId("account-email")).not.toBeNull();
    await userEvent.click(screen.getByTestId("account-sign-out-everywhere"));
    await confirm();
    expect(api.signOutEverywhere).toHaveBeenCalled();
  });

  it("shows a refused sign-out (reauth) as its own sentence", async () => {
    const api = fakeApi();
    vi.mocked(api.signOutEverywhere).mockRejectedValueOnce(
      new AccountError("reauth", 403),
    );
    const onSignedOutEverywhere = vi.fn();
    await show(api, { onSignedOutEverywhere });
    await userEvent.click(screen.getByTestId("account-sign-out-everywhere"));
    await confirm();
    expect(
      (await screen.findByTestId("account-sessions-error")).textContent,
    ).toContain("Sign in again");
    expect(onSignedOutEverywhere).not.toHaveBeenCalled();
  });

  it("names each membership, says when the cockpit lists no name, and opens one through the host", async () => {
    const onOpen = vi.fn();
    await show(fakeApi(), { onOpenMembership: onOpen });
    expect(
      (await screen.findByTestId("account-membership-org:acme")).textContent,
    ).toContain("Acme");
    expect(byId("account-membership-app:acme:gone")?.textContent).toContain(
      "app:acme:gone (name not listed)",
    );
    await userEvent.click(screen.getAllByRole("button", { name: "Open" })[0]);
    expect(onOpen).toHaveBeenCalledWith(
      expect.objectContaining({ scope: "org:acme" }),
    );
  });
});

describe("explicit states", () => {
  it("shows a failed profile load as its own state", async () => {
    await show(fakeApi(new AccountError("person_session_required", 401)));
    expect(byId("account-error")?.textContent).toContain("Sign in again");
  });

  it("asks for no sessions or memberships when the host leaves them out", async () => {
    const api = fakeApi();
    await show(api, { parts: { sessions: false, memberships: false } });
    expect(api.sessions).not.toHaveBeenCalled();
    expect(api.memberships).not.toHaveBeenCalled();
    expect(byId("account-sign-out-everywhere")).toBeNull();
  });

  it("never says the internal word on the screen", async () => {
    await show(fakeApi());
    expect(document.body.textContent?.toLowerCase()).not.toContain("tenant");
  });
});

describe("My account as the approved v3 board", () => {
  it("has the page title and the line under it", async () => {
    await show(fakeApi());
    expect(
      screen.getByRole("heading", { level: 1, name: "My account" }),
    ).toBeTruthy();
    expect(
      screen.getByText(
        "Your name, your sign-in, and the places where you are a member.",
      ),
    ).toBeTruthy();
  });

  it("groups the parts in the cards Profile, Sign-in and Where you are a member", async () => {
    await show(fakeApi(), { onSignedOutEverywhere: vi.fn() });
    const profile = screen.getByRole("region", { name: "Profile" });
    expect(within(profile).getByTestId("account-email").textContent).toBe(
      "ana@example.test",
    );
    expect(
      within(profile).getByText("You sign in with this email."),
    ).toBeTruthy();
    const signIn = screen.getByRole("region", { name: "Sign-in" });
    expect(
      within(signIn).getByRole("button", { name: "Change the password" }),
    ).toBeTruthy();
    expect(
      within(signIn).getByRole("button", { name: "Replace the authenticator" }),
    ).toBeTruthy();
    expect(
      within(signIn).getByRole("button", { name: "Sign out everywhere" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("region", { name: "Where you are a member" }),
    ).toBeTruthy();
  });

  it("opens the password form only from its row", async () => {
    await show(fakeApi());
    expect(byId("account-password-current")).toBeNull();
    await userEvent.click(
      screen.getByRole("button", { name: "Change the password" }),
    );
    expect(byId("account-password-current")).not.toBeNull();
  });

  it("says whether an authenticator is set up, and names the action for each case", async () => {
    await show(fakeApi());
    const signIn = screen.getByRole("region", { name: "Sign-in" });
    expect(within(signIn).getByText("Set up")).toBeTruthy();
    expect(byId("account-authenticator-password")).toBeNull();
    await userEvent.click(
      within(signIn).getByRole("button", { name: "Replace the authenticator" }),
    );
    expect(byId("account-authenticator-password")).not.toBeNull();
  });

  it("offers to set up an authenticator when there is none", async () => {
    await show(fakeApi({ ...PROFILE, has_authenticator: false }));
    const signIn = screen.getByRole("region", { name: "Sign-in" });
    expect(within(signIn).getByText("Not set up")).toBeTruthy();
    expect(
      within(signIn).getByRole("button", { name: "Set up an authenticator" }),
    ).toBeTruthy();
  });

  it("offers no Sign out everywhere unless the host says where the person goes after it", async () => {
    await show(fakeApi());
    expect(byId("account-sign-out-everywhere")).toBeNull();
  });

  it("Sign out everywhere: a confirmation first, then the route, then the host's sign-in page", async () => {
    const api = fakeApi();
    const onSignedOutEverywhere = vi.fn();
    await show(api, { parts: { sessions: false }, onSignedOutEverywhere });
    expect(api.sessions).not.toHaveBeenCalled();
    await userEvent.click(screen.getByTestId("account-sign-out-everywhere"));
    expect(api.signOutEverywhere).not.toHaveBeenCalled();
    const dialog = (await screen.findByTestId("account-confirm")).textContent;
    expect(dialog).toContain("Every session ends, this one too.");
    // The /v1/me routes send the person an email; they keep no audit trail.
    expect(dialog).toContain("We send you an email about this change.");
    expect(dialog).not.toContain("audit trail");
    await confirm();
    expect(api.signOutEverywhere).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(onSignedOutEverywhere).toHaveBeenCalledTimes(1));
  });

  it("lists each place with its kind and the role in words", async () => {
    await show(fakeApi());
    const org = await screen.findByTestId("account-membership-org:acme");
    expect(org.textContent).toContain("Acme");
    expect(org.textContent).toContain("Organisation");
    expect(org.textContent).toContain("Role: Admin");
    expect(byId("account-membership-app:acme:gone")?.textContent).toContain(
      "App",
    );
  });

  it("says that an owner is in every app only when the person owns an organisation", async () => {
    const api = fakeApi();
    await show(api);
    await screen.findByTestId("account-membership-org:acme");
    expect(
      screen.queryByText(
        "An organisation owner is a member of every app automatically.",
      ),
    ).toBeNull();
  });

  it("shows the owner note for an organisation owner", async () => {
    const api = fakeApi();
    vi.mocked(api.memberships).mockResolvedValueOnce([
      {
        scope: "org:acme",
        kind: "org",
        org: "acme",
        app_ns: null,
        role_name: "owner",
        label: "Acme",
      },
    ]);
    await show(api);
    expect(
      await screen.findByText(
        "An organisation owner is a member of every app automatically.",
      ),
    ).toBeTruthy();
  });
});

describe("a step-up refusal offers the host's Sign in again (as Members, Roles, Settings)", () => {
  it("Sign out everywhere refused with reauth: the banner has Sign in again, and it calls the host", async () => {
    const api = fakeApi();
    vi.mocked(api.signOutEverywhere).mockRejectedValueOnce(
      new AccountError("reauth", 403),
    );
    const onSignInAgain = vi.fn();
    const onSignedOutEverywhere = vi.fn();
    await show(api, { onSignInAgain, onSignedOutEverywhere });
    await userEvent.click(screen.getByTestId("account-sign-out-everywhere"));
    await confirm();
    const banner = await screen.findByTestId("account-sessions-error");
    await userEvent.click(
      within(banner).getByRole("button", { name: "Sign in again" }),
    );
    expect(onSignInAgain).toHaveBeenCalledTimes(1);
    expect(onSignedOutEverywhere).not.toHaveBeenCalled();
  });

  it("the authenticator refused with reauth: the banner has Sign in again", async () => {
    const api = fakeApi({ ...PROFILE, has_authenticator: false });
    vi.mocked(api.beginAuthenticator).mockRejectedValueOnce(
      new AccountError("reauth", 403),
    );
    const onSignInAgain = vi.fn();
    await show(api, { onSignInAgain });
    await userEvent.click(screen.getByTestId("account-authenticator-open"));
    await userEvent.type(
      field("account-authenticator-password"),
      fakePassword(),
    );
    await userEvent.click(screen.getByTestId("account-authenticator-begin"));
    const banner = await screen.findByTestId("account-authenticator-error");
    await userEvent.click(
      within(banner).getByRole("button", { name: "Sign in again" }),
    );
    expect(onSignInAgain).toHaveBeenCalledTimes(1);
  });

  it("another refusal, or no host prop: no Sign in again button", async () => {
    const api = fakeApi();
    vi.mocked(api.signOutEverywhere).mockRejectedValueOnce(
      new AccountError("unavailable", 503),
    );
    await show(api, { onSignInAgain: vi.fn(), onSignedOutEverywhere: vi.fn() });
    await userEvent.click(screen.getByTestId("account-sign-out-everywhere"));
    await confirm();
    const banner = await screen.findByTestId("account-sessions-error");
    expect(
      within(banner).queryByRole("button", { name: "Sign in again" }),
    ).toBeNull();
  });
});

describe("one look for one state (beta.33)", () => {
  it("a refused step-up is a WARNING banner, as on Members, Roles and Settings", async () => {
    const api = fakeApi();
    vi.mocked(api.signOutEverywhere).mockRejectedValueOnce(
      new AccountError("reauth", 403),
    );
    await show(api, { onSignInAgain: vi.fn(), onSignedOutEverywhere: vi.fn() });
    await userEvent.click(screen.getByTestId("account-sign-out-everywhere"));
    await confirm();
    const banner = await screen.findByTestId("account-sessions-error");
    expect(banner.getAttribute("data-variant")).toBe("warning");
  });

  it("another refusal stays a destructive banner", async () => {
    const api = fakeApi();
    vi.mocked(api.signOutEverywhere).mockRejectedValueOnce(
      new AccountError("unavailable", 503),
    );
    await show(api, { onSignedOutEverywhere: vi.fn() });
    await userEvent.click(screen.getByTestId("account-sign-out-everywhere"));
    await confirm();
    const banner = await screen.findByTestId("account-sessions-error");
    expect(banner.getAttribute("data-variant")).toBe("destructive");
  });

  it("Sign out everywhere is an OUTLINED destructive button, as the board", async () => {
    await show(fakeApi(), { onSignedOutEverywhere: vi.fn() });
    const button = screen.getByTestId("account-sign-out-everywhere");
    expect(button.className).toContain("border-ajna-destructive");
    expect(button.className).toContain("bg-transparent");
    expect(button.className).not.toContain("bg-ajna-secondary");
  });
});
