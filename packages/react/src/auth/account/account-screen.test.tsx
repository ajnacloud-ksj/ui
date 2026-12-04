import { render, screen, waitFor } from "@testing-library/react";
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
  sub: "sub-ana",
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
        label: "Acme",
        role_name: "admin",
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
  await userEvent.click(await screen.findByTestId("scope-members-confirm-ok"));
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
});

describe("password", () => {
  it("shows the rule, names what a new password misses, and blocks the save", async () => {
    await show(fakeApi());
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
    await userEvent.type(field("account-password-current"), current);
    await userEvent.type(field("account-password-new"), proposed);
    await userEvent.type(field("account-password-repeat"), proposed);
    await userEvent.click(screen.getByTestId("account-password-save"));
    expect(api.changePassword).toHaveBeenCalledWith(current, proposed);
  });

  it("clears every password field after a refused change", async () => {
    const api = fakeApi();
    vi.mocked(api.changePassword).mockRejectedValueOnce(
      new AccountError("password_reused", 400),
    );
    const proposed = fakePassword();
    await show(api);
    await userEvent.type(field("account-password-current"), fakePassword());
    await userEvent.type(field("account-password-new"), proposed);
    await userEvent.type(field("account-password-repeat"), proposed);
    await userEvent.click(screen.getByTestId("account-password-save"));
    await screen.findByTestId("account-password-error");
    for (const id of [
      "account-password-current",
      "account-password-new",
      "account-password-repeat",
    ])
      expect(field(id).value, id).toBe("");
  });

  it("refuses two different new passwords before sending", async () => {
    const api = fakeApi();
    await show(api);
    await userEvent.type(field("account-password-current"), fakePassword());
    await userEvent.type(field("account-password-new"), fakePassword());
    await userEvent.type(field("account-password-repeat"), fakePassword());
    await userEvent.click(screen.getByTestId("account-password-save"));
    expect(api.changePassword).not.toHaveBeenCalled();
    expect(byId("account-password-error")?.textContent).toContain(
      "not the same",
    );
  });

  it("shows a wrong current password as its own sentence", async () => {
    const api = fakeApi();
    vi.mocked(api.changePassword).mockRejectedValueOnce(
      new AccountError("wrong_password", 400),
    );
    const proposed = fakePassword();
    await show(api);
    await userEvent.type(field("account-password-current"), fakePassword());
    await userEvent.type(field("account-password-new"), proposed);
    await userEvent.type(field("account-password-repeat"), proposed);
    await userEvent.click(screen.getByTestId("account-password-save"));
    expect(
      (await screen.findByTestId("account-password-error")).textContent,
    ).toContain("current password is not correct");
  });
});

describe("authenticator", () => {
  it("replaces it after step-up (password and current code), then verifies the new code", async () => {
    const api = fakeApi();
    const password = fakePassword();
    const [oldCode, newCode] = [fakeOneTimeCode(), fakeOneTimeCode()];
    await show(api);
    await userEvent.type(field("account-authenticator-password"), password);
    await typeCode("account-authenticator-current-code", oldCode);
    await userEvent.click(screen.getByTestId("account-authenticator-begin"));
    expect(api.beginAuthenticator).toHaveBeenCalledWith({
      current_password: password,
      current_code: oldCode,
    });
    expect(await screen.findByTestId("account-authenticator-qr")).toBeTruthy();
    await typeCode("account-authenticator-code", newCode);
    await userEvent.click(screen.getByTestId("account-authenticator-verify"));
    expect(api.verifyAuthenticator).toHaveBeenCalledWith(newCode);
    expect(
      (await screen.findByTestId("account-authenticator-done")).textContent,
    ).toContain("email");
  });

  it("asks only for the password when there is no authenticator, and offers no removal", async () => {
    await show(fakeApi({ ...PROFILE, has_authenticator: false }));
    expect(byId("account-authenticator-current-code")).toBeNull();
    expect(screen.getByTestId("account-authenticator-begin").textContent).toBe(
      "Add an authenticator",
    );
    expect(screen.queryByRole("button", { name: /remove/i })).toBeNull();
  });

  async function reachSetup(api: AccountApi) {
    await show(api);
    await userEvent.type(
      field("account-authenticator-password"),
      fakePassword(),
    );
    await typeCode("account-authenticator-current-code", fakeOneTimeCode());
    await userEvent.click(screen.getByTestId("account-authenticator-begin"));
    await screen.findByTestId("account-authenticator-qr");
  }

  it("lets the person type a wrong code again", async () => {
    const api = fakeApi();
    vi.mocked(api.verifyAuthenticator).mockRejectedValueOnce(
      new AccountError("invalid_code", 400),
    );
    await reachSetup(api);
    await typeCode("account-authenticator-code", fakeOneTimeCode());
    await userEvent.click(screen.getByTestId("account-authenticator-verify"));
    expect(
      (await screen.findByTestId("account-authenticator-error")).textContent,
    ).toContain("code is not correct");
    expect(byId("account-authenticator-qr")).not.toBeNull();
  });

  it("returns to the step-up when the set-up expired: the secret leaves the page", async () => {
    const api = fakeApi();
    vi.mocked(api.verifyAuthenticator).mockRejectedValueOnce(
      new AccountError("setup_expired", 410),
    );
    await reachSetup(api);
    await typeCode("account-authenticator-code", fakeOneTimeCode());
    await userEvent.click(screen.getByTestId("account-authenticator-verify"));
    expect(
      (await screen.findByTestId("account-authenticator-error")).textContent,
    ).toContain("Start again");
    expect(byId("account-authenticator-qr")).toBeNull();
    expect(byId("account-authenticator-begin")).not.toBeNull();
  });

  it("cancels a set-up back to the step-up", async () => {
    await reachSetup(fakeApi());
    await userEvent.click(screen.getByTestId("account-authenticator-cancel"));
    expect(byId("account-authenticator-qr")).toBeNull();
    expect(byId("account-authenticator-begin")).not.toBeNull();
  });

  it("clears the typed password after a refused step-up", async () => {
    const api = fakeApi();
    vi.mocked(api.beginAuthenticator).mockRejectedValueOnce(
      new AccountError("wrong_password", 400),
    );
    await show(api);
    await userEvent.type(
      field("account-authenticator-password"),
      fakePassword(),
    );
    await userEvent.click(screen.getByTestId("account-authenticator-begin"));
    await screen.findByTestId("account-authenticator-error");
    expect(field("account-authenticator-password").value).toBe("");
  });

  it("shows a refused step-up as its own sentence", async () => {
    const api = fakeApi();
    vi.mocked(api.beginAuthenticator).mockRejectedValueOnce(
      new AccountError("invalid_code", 400),
    );
    await show(api);
    await userEvent.type(
      field("account-authenticator-password"),
      fakePassword(),
    );
    await userEvent.click(screen.getByTestId("account-authenticator-begin"));
    expect(
      (await screen.findByTestId("account-authenticator-error")).textContent,
    ).toContain("code is not correct");
  });
});

describe("sessions and memberships", () => {
  it("lists the sessions, marks this one, and ends another after a confirmation", async () => {
    const api = fakeApi();
    await show(api);
    expect(byId("account-session-s1")?.textContent).toContain("This session");
    expect(byId("account-session-s1-end")).toBeNull();
    await userEvent.click(screen.getByTestId("account-session-s2-end"));
    expect(api.endSession).not.toHaveBeenCalled();
    await confirm();
    expect(api.endSession).toHaveBeenCalledWith("s2");
  });

  it("signs out everywhere after a confirmation", async () => {
    const api = fakeApi();
    await show(api);
    await userEvent.click(screen.getByTestId("account-sign-out-everywhere"));
    await confirm();
    expect(api.signOutEverywhere).toHaveBeenCalled();
  });

  it("shows a refused end (step-up) as its own sentence", async () => {
    const api = fakeApi();
    vi.mocked(api.signOutEverywhere).mockRejectedValueOnce(
      new AccountError("reauth", 403),
    );
    await show(api);
    await userEvent.click(screen.getByTestId("account-sign-out-everywhere"));
    await confirm();
    expect(
      (await screen.findByTestId("account-sessions-error")).textContent,
    ).toContain("Sign in again");
  });

  it("lists the memberships from the server and opens one through the host", async () => {
    const onOpen = vi.fn();
    await show(fakeApi(), { onOpenMembership: onOpen });
    expect(byId("account-membership-org:acme")?.textContent).toContain("admin");
    await userEvent.click(screen.getByRole("button", { name: "Open" }));
    expect(onOpen).toHaveBeenCalledWith(
      expect.objectContaining({ scope: "org:acme" }),
    );
  });
});

describe("explicit states", () => {
  it("shows a failed load as its own state", async () => {
    await show(fakeApi(new AccountError("forbidden", 403)));
    expect(byId("account-error")?.textContent).toContain("permission");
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
