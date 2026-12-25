import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type { Me } from "../members/scoped/scope-contract";
import { OrgSettingsScreen } from "./org-settings-screen";
import {
  orgSettingsApi,
  type OrgSettingsApi,
  OrgSettingsError,
} from "./settings-api";
import type { OrgSettings } from "./settings-contract";

const SCOPE = "org:acme";
const NOW = 1_800_000_000;
const SETTINGS: OrgSettings = {
  version: 4,
  values: {
    display_name: "Acme",
    primary_color: "#112233",
    logo_url: null,
    door_host: "acme.example.test",
    require_authenticator: false,
  },
  source: {
    display_name: "org",
    primary_color: "onboarding",
    logo_url: "default",
    door_host: "onboarding",
    require_authenticator: "default",
  },
};
const ADMIN: Me = {
  scope: SCOPE,
  role_name: "admin",
  capabilities: ["scope.read", "settings.write", "audit.read"],
  step_up_until: NOW + 600,
};

function fakeApi(me: Me | Error = ADMIN, settings = SETTINGS): OrgSettingsApi {
  return {
    me: vi.fn(async () => {
      if (me instanceof Error) throw me;
      return me;
    }),
    settings: vi.fn(async () => settings),
    save: vi.fn(async () => ({ ...settings, version: settings.version + 1 })),
    uploadLogo: vi.fn(async () => ({
      logo_url: "https://cdn.example.test/acme/logo.png",
      version: settings.version + 1,
    })),
    audit: vi.fn(async () => ({
      entries: [
        {
          at: "2026-12-04T01:00:00Z",
          actor: "sub-a",
          action: "settings.change",
          scope: SCOPE,
        },
      ],
    })),
  };
}

async function show(api: OrgSettingsApi, scope = SCOPE) {
  render(
    <OrgSettingsScreen
      api={api}
      scope={scope}
      label="Acme"
      nowSeconds={() => NOW}
    />,
  );
  await waitFor(() =>
    expect(screen.queryByText("Loading the settings…")).toBeNull(),
  );
}
const byId = (id: string) => screen.queryByTestId(id);
const input = (id: string) => screen.getByTestId(id) as HTMLInputElement;
async function confirm() {
  await userEvent.click(await screen.findByTestId("scope-members-confirm-ok"));
}

describe("what is shown", () => {
  it("shows each value with its source, the door read-only, and the activity on its tab", async () => {
    await show(fakeApi());
    expect(input("org-settings-name").value).toBe("Acme");
    expect(byId("org-settings-source-display_name")?.textContent).toBe(
      "Organisation's own value",
    );
    expect(byId("org-settings-source-primary_color")?.textContent).toBe(
      "From onboarding",
    );
    expect(input("org-settings-door").value).toBe("acme.example.test");
    expect(byId("org-settings-no-logo")).not.toBeNull();
    await userEvent.click(screen.getByRole("tab", { name: "Activity" }));
    expect(
      (await screen.findByTestId("org-settings-audit")).textContent,
    ).toContain("settings.change");
  });

  it("shows the values read-only with scope.read alone", async () => {
    await show(fakeApi({ ...ADMIN, capabilities: ["scope.read"] }));
    expect(input("org-settings-name").readOnly).toBe(true);
    expect(byId("org-settings-save")).toBeNull();
    expect(byId("org-settings-logo-file")).toBeNull();
    expect(byId("org-settings-clear-display_name")).toBeNull();
  });

  it("refuses a person who can neither read nor change", async () => {
    await show(fakeApi({ ...ADMIN, capabilities: [] }));
    expect(byId("org-settings-error")?.textContent).toContain("permission");
  });

  it("opens only for an org scope", async () => {
    const api = fakeApi();
    await show(api, "app:acme:pharma_qr");
    expect(byId("org-settings-error")?.textContent).toContain(
      "belong to an org",
    );
    expect(api.me).not.toHaveBeenCalled();
  });

  it("offers no change when a value's source is outside the contract", async () => {
    await show(
      fakeApi(ADMIN, {
        ...SETTINGS,
        source: { ...SETTINGS.source, logo_url: "guess" as never },
      }),
    );
    expect(byId("org-settings-unknown-source")?.textContent).toContain(
      "logo_url",
    );
    expect(byId("org-settings-save")).toBeNull();
  });
});

describe("changes", () => {
  it("saves only the changed values after a confirmation, with the current version", async () => {
    const api = fakeApi();
    await show(api);
    await userEvent.clear(input("org-settings-name"));
    await userEvent.type(input("org-settings-name"), "Acme Ltd");
    await userEvent.click(
      screen.getByTestId("org-settings-require-authenticator"),
    );
    await userEvent.click(screen.getByTestId("org-settings-save"));
    expect(
      (await screen.findByTestId("scope-members-confirm")).textContent,
    ).toContain("every member must use an authenticator");
    await confirm();
    expect(api.save).toHaveBeenCalledWith(
      SCOPE,
      { display_name: "Acme Ltd", require_authenticator: true },
      4,
    );
  });

  it("names a bad value and blocks the save", async () => {
    await show(fakeApi());
    await userEvent.clear(input("org-settings-color"));
    await userEvent.type(input("org-settings-color"), "red");
    expect(screen.getByText(/six hexadecimal digits/)).toBeTruthy();
    expect(
      (screen.getByTestId("org-settings-save") as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it("clears the org's own colour back to the default after a confirmation", async () => {
    const api = fakeApi(ADMIN, {
      ...SETTINGS,
      source: { ...SETTINGS.source, primary_color: "org" },
    });
    await show(api);
    await userEvent.click(
      screen.getByTestId("org-settings-clear-primary_color"),
    );
    await confirm();
    expect(api.save).toHaveBeenCalledWith(SCOPE, { primary_color: "" }, 4);
  });

  it("uploads a logo only after the confirmation; the upload saves it", async () => {
    const api = fakeApi();
    await show(api);
    await userEvent.upload(
      screen.getByTestId("org-settings-logo-file"),
      new File(["png"], "logo.png", { type: "image/png" }),
    );
    expect(api.uploadLogo).not.toHaveBeenCalled();
    await confirm();
    expect(api.uploadLogo).toHaveBeenCalledWith(SCOPE, expect.any(File));
    expect(api.save).not.toHaveBeenCalled();
  });

  it("offers only the explicit image types, never SVG", async () => {
    await show(fakeApi());
    const accept = input("org-settings-logo-file").accept;
    expect(accept.split(",")).toEqual([
      "image/png",
      "image/jpeg",
      "image/webp",
    ]);
    expect(accept).not.toContain("svg");
  });

  it("shows a version conflict as its own notice", async () => {
    const api = fakeApi(ADMIN, {
      ...SETTINGS,
      source: { ...SETTINGS.source, primary_color: "org" },
    });
    vi.mocked(api.save).mockRejectedValueOnce(
      new OrgSettingsError("version_conflict", 409),
    );
    await show(api);
    await userEvent.click(
      screen.getByTestId("org-settings-clear-primary_color"),
    );
    await confirm();
    expect(
      (await screen.findByTestId("org-settings-notice")).textContent,
    ).toContain("Someone else changed");
  });

  it("offers no change once the step-up window is over", async () => {
    await show(fakeApi({ ...ADMIN, step_up_until: NOW - 1 }));
    expect(byId("org-settings-reauth")).not.toBeNull();
    expect(input("org-settings-name").readOnly).toBe(true);
    expect(byId("org-settings-save")).toBeNull();
  });
});

it("never says the internal word on the screen", async () => {
  await show(fakeApi());
  expect(document.body.textContent?.toLowerCase()).not.toContain("tenant");
});

describe("the step-up banner's Sign in again action (the host's)", () => {
  it("shows a Sign in again button when the host gives onSignInAgain, and calls it", async () => {
    const onSignInAgain = vi.fn();
    render(
      <OrgSettingsScreen
        api={fakeApi({ ...ADMIN, step_up_until: NOW - 1 })}
        scope={SCOPE}
        label="Acme"
        nowSeconds={() => NOW}
        onSignInAgain={onSignInAgain}
      />,
    );
    const banner = await screen.findByTestId("org-settings-reauth");
    await userEvent.click(
      within(banner).getByRole("button", { name: "Sign in again" }),
    );
    expect(onSignInAgain).toHaveBeenCalledTimes(1);
  });

  it("without the prop the banner has no button (as before)", async () => {
    await show(fakeApi({ ...ADMIN, step_up_until: NOW - 1 }));
    const banner = screen.getByTestId("org-settings-reauth");
    expect(within(banner).queryByRole("button")).toBeNull();
  });
});

describe("the platform's 503 answers, through the real client", () => {
  const ME_URL = "/v1/scopes/org%3Aacme/me?env=dev";
  const SETTINGS_URL = "/v1/scopes/org%3Aacme/settings?env=dev";
  const LOGO_URL = "/v1/scopes/org%3Aacme/settings/logo?env=dev";

  function platform(answers: Record<string, [number, unknown]>) {
    const fetch = vi.fn(async (url: string) => {
      const [status, body] = answers[url] ?? [200, { entries: [] }];
      return new Response(JSON.stringify(body), {
        status,
        headers: { "Content-Type": "application/json" },
      });
    });
    return orgSettingsApi({ env: "dev", apiBase: "", fetch, csrf: () => "c1" });
  }

  it.each([
    [
      "membership_unavailable",
      "The settings are not available right now. Try again in a few minutes.",
    ],
    ["branding_unavailable", "Logos cannot be uploaded on this platform yet."],
    [
      "logo_upload_unavailable",
      "Logos cannot be uploaded on this platform yet.",
    ],
  ])(
    "a logo upload refused with %s shows its own sentence, never 'does not know'",
    async (code, text) => {
      await show(
        platform({
          [ME_URL]: [200, ADMIN],
          [SETTINGS_URL]: [200, SETTINGS],
          [LOGO_URL]: [503, { code, error: "down" }],
        }),
      );
      await userEvent.upload(
        screen.getByTestId("org-settings-logo-file"),
        new File(["png"], "logo.png", { type: "image/png" }),
      );
      await confirm();
      const notice = await screen.findByTestId("org-settings-notice");
      expect(notice.textContent).toContain(text);
      expect(document.body.textContent).not.toContain("does not know");
    },
  );

  it("a settings read refused with membership_unavailable says the outage, never 'does not know'", async () => {
    await show(
      platform({
        [ME_URL]: [200, ADMIN],
        [SETTINGS_URL]: [
          503,
          { code: "membership_unavailable", error: "down" },
        ],
      }),
    );
    expect(
      await screen.findByText(
        "The settings are not available right now. Try again in a few minutes.",
      ),
    ).not.toBeNull();
    expect(document.body.textContent).not.toContain("does not know");
  });
});
