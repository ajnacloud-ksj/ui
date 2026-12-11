import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type { Me } from "../members/scoped/scope-contract";
import { OrgSettingsScreen } from "./org-settings-screen";
import { type OrgSettingsApi, OrgSettingsError } from "./settings-api";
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

const tab = (name: string) => screen.getByRole("tab", { name });

describe("the page, as the approved v3 board", () => {
  it("has the page title, the line under it, and the tabs Settings and Activity", async () => {
    await show(fakeApi());
    expect(
      screen.getByRole("heading", { level: 1, name: "Settings of Acme" }),
    ).toBeTruthy();
    expect(
      screen.getByText(
        /A change needs the settings permission and a sign-in from the last hour/,
      ),
    ).toBeTruthy();
    expect(tab("Settings").getAttribute("aria-selected")).toBe("true");
    expect(tab("Activity")).toBeTruthy();
  });

  it("shows no Activity tab without audit.read", async () => {
    await show(
      fakeApi({ ...ADMIN, capabilities: ["scope.read", "settings.write"] }),
    );
    expect(screen.queryByRole("tab", { name: "Activity" })).toBeNull();
  });

  it("reads the activity only when its tab opens, once", async () => {
    const api = fakeApi();
    await show(api);
    expect(api.audit).not.toHaveBeenCalled();
    await userEvent.click(tab("Activity"));
    await screen.findByRole("list", { name: "Activity" }).catch(() => null);
    await waitFor(() => expect(api.audit).toHaveBeenCalledTimes(1));
    await userEvent.click(tab("Settings"));
    await userEvent.click(tab("Activity"));
    expect(api.audit).toHaveBeenCalledTimes(1);
  });

  it("groups the fields in two cards: Name and look, and Sign-in", async () => {
    await show(fakeApi());
    const look = screen.getByRole("region", { name: "Name and look" });
    const signIn = screen.getByRole("region", { name: "Sign-in" });
    expect(
      within(look).getByLabelText(/Name of the organisation/),
    ).toBeTruthy();
    expect(within(look).getByText(/Primary colour/)).toBeTruthy();
    expect(within(look).getByText(/^Logo/)).toBeTruthy();
    expect(
      within(signIn).getByText("The organisation's sign-in address"),
    ).toBeTruthy();
    expect(
      within(signIn).getByText(/Every member must use an authenticator/),
    ).toBeTruthy();
  });

  it("names the source of each value in words", async () => {
    await show(fakeApi());
    expect(byId("org-settings-source-display_name")?.textContent).toBe(
      "Organisation's own value",
    );
    expect(byId("org-settings-source-primary_color")?.textContent).toBe(
      "From onboarding",
    );
    expect(byId("org-settings-source-logo_url")?.textContent).toBe("Default");
  });

  it("offers the logo upload as a button, with the rule beside it", async () => {
    await show(fakeApi());
    expect(screen.getByText("Upload a logo")).toBeTruthy();
    expect(
      screen.getByText(
        /PNG, JPEG or WebP, at most 256 KB\. An SVG image is never accepted\./,
      ),
    ).toBeTruthy();
  });

  it("the save bar says what is not saved yet, and Discard puts the values back", async () => {
    await show(fakeApi());
    const bar = screen.getByRole("region", { name: "Changes" });
    expect(within(bar).getByText("No change to save.")).toBeTruthy();
    const color = input("org-settings-color");
    await userEvent.clear(color);
    await userEvent.type(color, "#122450");
    expect(
      within(bar).getByText("1 change not saved: Primary colour."),
    ).toBeTruthy();
    const name = input("org-settings-name");
    await userEvent.type(name, " Ltd");
    expect(
      within(bar).getByText(
        "2 changes not saved: Name of the organisation, Primary colour.",
      ),
    ).toBeTruthy();
    await userEvent.click(within(bar).getByRole("button", { name: "Discard" }));
    expect(input("org-settings-color").value).toBe("#112233");
    expect(within(bar).getByText("No change to save.")).toBeTruthy();
  });

  it("the Activity tab lists only the settings changes, without a place chip (one place)", async () => {
    const api = fakeApi();
    api.audit = vi.fn(async () => ({
      entries: [
        {
          at: "2026-12-04T02:00:00Z",
          actor: "sub-a",
          action: "member.invite",
          scope: SCOPE,
          target: "sub-b",
        },
        {
          at: "2026-12-04T01:00:00Z",
          actor: "sub-a",
          action: "settings.write",
          scope: SCOPE,
          target: "primary_color",
          before: { primary_color: "#2463eb" },
          after: { primary_color: "#122450" },
        },
        {
          at: "2026-12-04T00:30:00Z",
          actor: "sub-a",
          action: "settings.logo",
          scope: SCOPE,
          target: "",
        },
      ],
    }));
    await show(api);
    await userEvent.click(tab("Activity"));
    const log = await screen.findByRole("region", { name: "Activity" });
    const rows = within(log).getAllByRole("listitem");
    expect(rows.map((r) => r.textContent)).toEqual([
      expect.stringContaining("changed the primary colour."),
      expect.stringContaining("changed the logo."),
    ]);
    expect(within(log).queryByText("Acme")).toBeNull();
  });

  it("offers Use the default only on fields with a default: never on the name", async () => {
    await show(
      fakeApi(ADMIN, {
        ...SETTINGS,
        values: {
          ...SETTINGS.values,
          logo_url: "https://cdn.example.test/l.png",
        },
        source: {
          ...SETTINGS.source,
          display_name: "org",
          primary_color: "org",
          logo_url: "org",
        },
      }),
    );
    expect(byId("org-settings-clear-display_name")).toBeNull();
    expect(byId("org-settings-clear-primary_color")).not.toBeNull();
    // A link-style action: the link colour, as Details (Members polish).
    expect(byId("org-settings-clear-primary_color")?.className).toContain(
      "text-ajna-link",
    );
    expect(byId("org-settings-clear-logo_url")).not.toBeNull();
  });

  it("names the copy control beside the sign-in address in words", async () => {
    await show(fakeApi());
    const copy = screen.getByRole("button", {
      name: "Copy the sign-in address",
    });
    // A visible word, not only the icon (its hidden text is "Copy to clipboard").
    expect(within(copy).getByText("Copy", { exact: true })).toBeTruthy();
  });

  it("shows no save bar to a person who can only read", async () => {
    await show(fakeApi({ ...ADMIN, capabilities: ["scope.read"] }));
    expect(screen.queryByRole("region", { name: "Changes" })).toBeNull();
  });
});

describe("the host's known /me answer (portal-ui #129: the org /me read once per load)", () => {
  const showKnown = async (api: OrgSettingsApi, knownMe: unknown) => {
    render(
      <OrgSettingsScreen
        api={api}
        scope={SCOPE}
        label="Acme"
        nowSeconds={() => NOW}
        knownMe={knownMe as never}
      />,
    );
    await waitFor(() =>
      expect(screen.queryByText("Loading the settings…")).toBeNull(),
    );
  };

  it("uses the host's answer for this scope and does not read /me again", async () => {
    const api = fakeApi();
    await showKnown(api, [ADMIN]);
    expect(api.me).not.toHaveBeenCalled();
    expect(input("org-settings-name").value).toBe("Acme");
  });

  it("reads /me itself when the host's answers are for another scope", async () => {
    const api = fakeApi();
    await showKnown(api, [{ ...ADMIN, scope: "org:other" }]);
    expect(api.me).toHaveBeenCalledTimes(1);
  });

  it("shows the host's known refusal without asking again", async () => {
    const api = fakeApi();
    await showKnown(api, [
      { scope: SCOPE, refused: new OrgSettingsError("forbidden", 403) },
    ]);
    expect(api.me).not.toHaveBeenCalled();
    expect(byId("org-settings-error")?.textContent).toContain("permission");
  });

  it("reads /me fresh after a change (the host's answer is from the start of the load)", async () => {
    const api = fakeApi(ADMIN, {
      ...SETTINGS,
      source: { ...SETTINGS.source, primary_color: "org" },
    });
    await showKnown(api, [ADMIN]);
    await userEvent.click(
      screen.getByTestId("org-settings-clear-primary_color"),
    );
    await userEvent.click(
      await screen.findByTestId("scope-members-confirm-ok"),
    );
    await waitFor(() => expect(api.me).toHaveBeenCalledTimes(1));
  });
});
