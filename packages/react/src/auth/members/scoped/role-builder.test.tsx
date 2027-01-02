import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { RoleBuilder } from "./role-builder";
import type { CapabilityMenu } from "./role-contract";
import { type ScopeMembersApi, ScopeMembersError } from "./scope-api";
import type { Me, RoleDefinition } from "./scope-contract";

const SCOPE = "app:acme:pharma_qr";
const NOW = 1_800_000_000;
const role = (
  name: string,
  base: RoleDefinition["base"],
  capabilities: string[] = [],
  version = 1,
): RoleDefinition => ({
  scope: SCOPE,
  name,
  base,
  capabilities,
  version,
  updated_by: "sub-a",
  updated_at: "2026-12-04T00:00:00Z",
});
const ROLES = [
  role("viewer", "viewer"),
  role("member", "member"),
  role("admin", "admin"),
  role("owner", "owner"),
  role("picker", "member", ["app.picking.write"], 3),
];
const MENU: CapabilityMenu = {
  app_ns: "pharma_qr",
  capabilities: [
    {
      name: "app.picking.write",
      label: "Create and scan pick lists",
      tables: ["pick_lists"],
      reads: ["plants"],
      checked_in: ["handlers/picking.py"],
    },
    {
      name: "app.inventory.write",
      label: "Change the inventory",
      tables: ["plants"],
      reads: [],
      checked_in: ["handlers/plants.py"],
    },
  ],
  starter_roles: [
    { name: "packer", base: "member", capabilities: ["app.picking.write"] },
  ],
};
const ADMIN: Me = {
  scope: SCOPE,
  role_name: "admin",
  capabilities: ["members.read", "roles.define", "app.picking.write"],
  step_up_until: NOW + 600,
};

function fakeApi(me: Me | Error, roles = ROLES): ScopeMembersApi {
  return {
    scopes: vi.fn(),
    me: vi.fn(async () => {
      if (me instanceof Error) throw me;
      return me;
    }),
    members: vi.fn(),
    roles: vi.fn(async () => roles),
    audit: vi.fn(),
    invite: vi.fn(),
    changeRole: vi.fn(),
    changeRoles: vi.fn(),
    setStatus: vi.fn(),
    remove: vi.fn(),
    accept: vi.fn(),
    roleVersions: vi.fn(async () => [
      role("picker", "member", [], 1),
      role("picker", "member", ["app.picking.write"], 2),
      role("picker", "member", ["app.picking.write"], 3),
    ]),
    putRole: vi.fn(async (_s, name: string, input) => ({
      ...role(name, input.base, input.capabilities),
      version: input.expected_version + 1,
    })),
    capabilityMenu: vi.fn(async () => MENU),
  };
}

async function show(api: ScopeMembersApi, scope = SCOPE) {
  render(
    <RoleBuilder
      api={api}
      scope={scope}
      label="Pharma QR"
      nowSeconds={() => NOW}
    />,
  );
  await waitFor(() => expect(screen.queryByText("Loading roles…")).toBeNull());
}
const byId = (id: string) => screen.queryByTestId(id);
const button = (id: string) => screen.getByTestId(id) as HTMLButtonElement;
const checkbox = (cap: string) =>
  within(screen.getByTestId(`role-cap-${cap}`)).getByRole(
    "checkbox",
  ) as HTMLInputElement;
async function confirm() {
  await userEvent.click(await screen.findByTestId("scope-members-confirm-ok"));
}

describe("what is shown", () => {
  it("lists the base roles read-only and the org's roles with their labels and version", async () => {
    const api = fakeApi(ADMIN);
    await show(api);
    expect(api.capabilityMenu).toHaveBeenCalledWith("pharma_qr", "acme");
    expect(byId("role-admin-edit")).toBeNull();
    expect(byId("role-admin")?.textContent).toContain("Base role");
    expect(byId("role-picker")?.textContent).toContain(
      "Create and scan pick lists",
    );
    expect(byId("role-picker")?.textContent).toContain("3");
  });

  it("lets a person without roles.define read but not change", async () => {
    await show(fakeApi({ ...ADMIN, capabilities: ["members.read"] }));
    expect(byId("role-picker")).not.toBeNull();
    expect(byId("role-builder-new")).toBeNull();
    expect(byId("role-picker-edit")).toBeNull();
  });

  it("shows the roles read-only to a person with no record here (an operator on an org)", async () => {
    const api = fakeApi(new ScopeMembersError("not_member", 404));
    await show(api);
    expect(byId("role-builder-read-only")?.textContent).toContain(
      "You are not a member of Pharma QR",
    );
    expect(byId("role-picker")).not.toBeNull();
    expect(byId("role-builder-new")).toBeNull();
    expect(byId("role-picker-edit")).toBeNull();
    expect(byId("role-builder-error")).toBeNull();
  });

  it("shows any other refusal of the person's answer as an error", async () => {
    await show(fakeApi(new ScopeMembersError("env_mismatch", 403)));
    expect(byId("role-builder-error")?.textContent).toContain(
      "another environment",
    );
  });

  it("names the read that failed when the capability menu is refused, never 'does not exist'", async () => {
    const api = fakeApi(ADMIN);
    api.capabilityMenu = vi.fn(async () => {
      throw new ScopeMembersError("unknown_scope", 422);
    });
    await show(api);
    const text = byId("role-builder-error")?.textContent ?? "";
    expect(text).toContain("The app's list of capabilities could not load.");
    expect(text).not.toContain("does not exist");
  });

  it("shows a refusal when the person can neither read nor define", async () => {
    await show(fakeApi({ ...ADMIN, capabilities: [] }));
    expect(byId("role-builder-error")?.textContent).toContain(
      "You do not have the permission",
    );
  });

  it("opens only for an app scope", async () => {
    const api = fakeApi(ADMIN);
    await show(api, "org:acme");
    expect(byId("role-builder-error")?.textContent).toContain(
      "one app in an org",
    );
    expect(api.me).not.toHaveBeenCalled();
  });

  it("names the capabilities of a role that the menu no longer has", async () => {
    await show(
      fakeApi(ADMIN, [...ROLES, role("old", "member", ["app.gone.write"])]),
    );
    expect(byId("role-builder-unknown-capabilities")?.textContent).toContain(
      "app.gone.write",
    );
  });
});

describe("compose a role", () => {
  it("preselects the least base that can hold the actions, offers bases up to the composer's own, and shows each action by its label", async () => {
    await show(fakeApi(ADMIN));
    await userEvent.click(button("role-builder-new"));
    const base = screen.getByTestId("role-editor-base") as HTMLSelectElement;
    expect(base.value).toBe("member"); // these actions change data
    expect(Array.from(base.options).map((o) => o.value)).toEqual([
      "viewer",
      "member",
      "admin",
    ]);
    // Plain words: the action's label, never its technical name or its tables.
    const picking = byId("role-cap-app.picking.write")?.textContent;
    expect(picking).not.toContain("app.picking.write");
    expect(picking).not.toContain("pick_lists");
    expect(checkbox("app.inventory.write").disabled).toBe(true);
    expect(byId("role-cap-app.inventory.write")?.textContent).toContain(
      "you do not have it yourself",
    );
  });

  it("names each problem and keeps save disabled until there is none", async () => {
    await show(fakeApi(ADMIN));
    await userEvent.click(button("role-builder-new"));
    await userEvent.type(screen.getByTestId("role-editor-name"), "admin");
    expect(byId("role-editor-problems")?.textContent).toContain(
      "is a base role",
    );
    expect(button("role-editor-save").disabled).toBe(true);
  });

  it("creates a role from a starter after a confirmation, with expected_version 0", async () => {
    const api = fakeApi(ADMIN);
    await show(api);
    await userEvent.click(button("role-builder-new"));
    await userEvent.type(screen.getByTestId("role-editor-name"), "packer");
    await userEvent.selectOptions(
      screen.getByTestId("role-editor-starter"),
      "packer",
    );
    expect(checkbox("app.picking.write").checked).toBe(true);
    await userEvent.click(button("role-editor-save"));
    expect(api.putRole).not.toHaveBeenCalled();
    expect(
      (await screen.findByTestId("scope-members-confirm")).textContent,
    ).toContain("adds app.picking.write");
    await confirm();
    expect(api.putRole).toHaveBeenCalledWith(SCOPE, "packer", {
      base: "member",
      capabilities: ["app.picking.write"],
      expected_version: 0,
    });
  });

  it("saves a new version of an existing role with its current version", async () => {
    const api = fakeApi(ADMIN);
    await show(api);
    await userEvent.click(button("role-picker-edit"));
    await userEvent.click(checkbox("app.picking.write"));
    await userEvent.click(button("role-editor-save"));
    await confirm();
    expect(api.putRole).toHaveBeenCalledWith(SCOPE, "picker", {
      base: "member",
      capabilities: [],
      expected_version: 3,
    });
  });

  it("shows a version conflict as its own notice", async () => {
    const api = fakeApi(ADMIN);
    vi.mocked(api.putRole).mockRejectedValueOnce(
      new ScopeMembersError("version_conflict", 409),
    );
    await show(api);
    await userEvent.click(button("role-picker-edit"));
    await userEvent.click(button("role-editor-save"));
    await confirm();
    expect(
      (await screen.findByTestId("role-builder-notice")).textContent,
    ).toContain("Someone else changed this");
  });

  it("after a version conflict, the next save sends the fresh version and succeeds", async () => {
    const api = fakeApi(ADMIN);
    vi.mocked(api.putRole).mockRejectedValueOnce(
      new ScopeMembersError("version_conflict", 409),
    );
    vi.mocked(api.roles)
      .mockResolvedValueOnce(ROLES)
      .mockResolvedValue([
        ...ROLES.slice(0, 4),
        role("picker", "member", ["app.picking.write"], 4),
      ]);
    await show(api);
    await userEvent.click(button("role-picker-edit"));
    await userEvent.click(button("role-editor-save"));
    await confirm();
    await screen.findByTestId("role-builder-notice");
    await userEvent.click(button("role-editor-save"));
    await confirm();
    expect(
      vi.mocked(api.putRole).mock.calls.map((c) => c[2].expected_version),
    ).toEqual([3, 4]);
    await waitFor(() => expect(byId("role-editor")).toBeNull());
  });

  it("shows a stored capability the menu no longer has as one the person can only clear", async () => {
    const api = fakeApi(ADMIN, [
      ...ROLES,
      role("old", "member", ["app.picking.write", "app.gone.write"], 2),
    ]);
    await show(api);
    expect(byId("role-old")?.textContent).toContain("app.gone.write (unknown");
    await userEvent.click(button("role-old-edit"));
    expect(byId("role-editor-problems")?.textContent).toContain(
      "app.gone.write",
    );
    expect(button("role-editor-save").disabled).toBe(true);
    await userEvent.click(checkbox("app.gone.write"));
    expect(byId("role-cap-app.gone.write")).toBeNull();
    expect(button("role-editor-save").disabled).toBe(false);
  });

  it("waits for no recent sign-in", async () => {
    await show(fakeApi({ ...ADMIN, step_up_until: NOW - 1 }));
    expect(screen.queryByText(/Sign in again/)).toBeNull();
    expect(button("role-builder-new").disabled).toBe(false);
    expect(button("role-picker-edit").disabled).toBe(false);
  });
});

it("lists a role's versions with what each one changed", async () => {
  await show(fakeApi(ADMIN));
  await userEvent.click(button("role-picker-versions"));
  const versions = await screen.findByTestId("role-versions");
  expect(within(versions).getByTestId("role-version-2").textContent).toContain(
    "added app.picking.write",
  );
  expect(within(versions).getByTestId("role-version-3").textContent).toContain(
    "Version 3",
  );
});

it("never says the internal word on the screen", async () => {
  await show(fakeApi(ADMIN));
  await userEvent.click(button("role-builder-new"));
  expect(document.body.textContent?.toLowerCase()).not.toContain("tenant");
});

describe("a save the server refuses for an old sign-in (403 reauth)", () => {
  it("says roles, not members, and offers the host's Sign in again", async () => {
    const onSignInAgain = vi.fn();
    const api = fakeApi(ADMIN);
    vi.mocked(api.putRole).mockRejectedValueOnce(
      new ScopeMembersError("reauth", 403),
    );
    render(
      <RoleBuilder
        api={api}
        scope={SCOPE}
        label="Pharma QR"
        onSignInAgain={onSignInAgain}
      />,
    );
    await userEvent.click(await screen.findByTestId("role-builder-new"));
    await userEvent.type(screen.getByTestId("role-editor-name"), "packer");
    await userEvent.click(button("role-editor-save"));
    await userEvent.click(
      await screen.findByTestId("scope-members-confirm-ok"),
    );
    const notice = await screen.findByTestId("role-builder-notice");
    expect(notice.textContent).toContain("Sign in again to change roles");
    expect(notice.textContent).not.toContain("members");
    await userEvent.click(
      within(notice).getByRole("button", { name: "Sign in again" }),
    );
    expect(onSignInAgain).toHaveBeenCalledTimes(1);
  });
});

describe("Roles words (the coordinator's two text fixes)", () => {
  it("shows each role's name capitalised, as on the Members page", async () => {
    await show(fakeApi(ADMIN));
    expect(byId("role-picker")?.textContent).toContain("Picker");
    expect(byId("role-picker")?.textContent).not.toMatch(/\bpicker\b/);
    expect(byId("role-admin")?.textContent).toContain("Admin");
  });
});
