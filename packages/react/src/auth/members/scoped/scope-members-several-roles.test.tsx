/**
 * Several roles per person in the shared Members screen (ui #135). Before, "Change the role" sent
 * the one-role change, which takes every other role away, and the list showed one role only.
 */
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { type ScopeMembersApi, ScopeMembersError } from "./scope-api";
import type { Me, Membership, RoleDefinition } from "./scope-contract";
import { ScopeMembersScreen } from "./scope-members-screen";

const SCOPE = "app:acme:takshaai";
const NOW = 1_800_000_000;
const DRAWINGS = "Upload, analyse and change drawings";
const READ = ["scope.read"];

function role(
  name: string,
  base: RoleDefinition["base"],
  effective_capabilities: string[],
  assign_via: RoleDefinition["assign_via"] = "members",
  label = name.charAt(0).toUpperCase() + name.slice(1),
): RoleDefinition {
  return {
    scope: SCOPE,
    name,
    base,
    capabilities: [],
    version: 1,
    updated_by: "sub-a",
    updated_at: "2026-12-04T00:00:00Z",
    label,
    assign_via,
    effective_capabilities,
  };
}
const ROLES = [
  role("viewer", "viewer", READ),
  role("member", "member", [...READ, "data.write"]),
  role("admin", "admin", [...READ, "members.invite", "app.drawings.write"]),
  role("owner", "owner", [...READ, "app.drawings.write"], "owner"),
  role("developer", "member", READ, "roster"),
  role("analyst", "member", [...READ, "app.drawings.write"], "members", "analyst"),
]; // prettier-ignore
const asha = (roles: Membership["roles"], role_name = "admin"): Membership => ({
  scope: SCOPE,
  sub: "asha",
  email: "asha@example.test",
  role_name,
  roles,
  status: "active",
  granted_by: "sub-a",
  granted_at: "2026-12-04T00:00:00Z",
});
const direct = (...names: string[]) =>
  names.map((name) => ({ role: name, origin: "direct" }));
const ADMIN: Me = {
  scope: SCOPE,
  role_name: "admin",
  capabilities: [
    "members.read",
    "members.invite",
    "members.role.assign",
    "members.remove",
  ],
  step_up_until: NOW + 600,
};

function fakeApi(member: Membership, roles = ROLES) {
  return {
    scopes: vi.fn(),
    me: vi.fn(async () => ADMIN),
    members: vi.fn(async () => [member]),
    roles: vi.fn(async () => roles),
    audit: vi.fn(),
    invite: vi.fn(),
    changeRole: vi.fn(),
    changeRoles: vi.fn(async () => member),
    setStatus: vi.fn(),
    remove: vi.fn(),
    accept: vi.fn(),
    roleVersions: vi.fn(),
    putRole: vi.fn(),
    capabilityMenu: vi.fn(async () => ({
      app_ns: "takshaai",
      capabilities: [
        {
          name: "app.drawings.write",
          label: DRAWINGS,
          tables: ["drawings"],
          reads: [],
          checked_in: [],
        },
      ],
      starter_roles: [],
    })),
  } satisfies ScopeMembersApi;
}

async function show(api: ScopeMembersApi, scope = SCOPE, orgScope?: string) {
  render(
    <ScopeMembersScreen
      api={api}
      scope={scope}
      orgScope={orgScope}
      label="Taksha AI"
      nowSeconds={() => NOW}
    />,
  );
  await screen.findByTestId("scope-member-asha");
}
async function openEditor() {
  await userEvent.click(screen.getByTestId("scope-member-asha-actions"));
  await userEvent.click(
    await screen.findByTestId("scope-member-asha-edit-roles"),
  );
  return screen.findByTestId("edit-roles");
}
const save = () => userEvent.click(screen.getByTestId("edit-roles-save"));
const tick = (name: string) =>
  userEvent.click(screen.getByTestId(`edit-roles-${name}`));

describe("a person with several roles", () => {
  it("is shown with every role, and is found by each of them", async () => {
    await show(fakeApi(asha(direct("admin", "analyst"))));
    const row = () => screen.queryByTestId("scope-member-asha");
    expect(row()?.textContent).toContain("Admin, Analyst");
    await userEvent.selectOptions(screen.getByLabelText("Role"), "analyst");
    expect(row()).toBeTruthy();
  });

  it("keeps the roles the admin did not touch: one call names the changes only", async () => {
    const api = fakeApi(asha(direct("admin", "analyst")));
    await show(api);
    await openEditor();
    await tick("admin");
    await tick("member");
    await save();
    await waitFor(() => expect(screen.queryByTestId("edit-roles")).toBeNull());
    expect(api.changeRoles.mock.calls).toEqual([
      [
        SCOPE,
        "asha",
        {
          changes: [
            { op: "assign", role: "member" },
            { op: "unassign", role: "admin" },
          ],
        },
      ],
    ]);
    expect(api.changeRole).not.toHaveBeenCalled();
  });

  it("offers only the roles given on this page, and says why the others stay", async () => {
    const api = fakeApi(
      asha([
        ...direct("analyst", "developer"),
        { role: "admin", origin: "org" },
      ]),
    );
    await show(api);
    const dialog = await openEditor();
    expect(within(dialog).queryByTestId("edit-roles-owner")).toBeNull();
    expect(within(dialog).queryByTestId("edit-roles-developer")).toBeNull();
    const kept = within(dialog).getByTestId("edit-roles-kept").textContent;
    expect(kept).toContain("Developer (given on the Developers page)");
    expect(kept).toContain("Admin (from the organisation)");
  });

  it("cannot be left without a role", async () => {
    await show(fakeApi(asha(direct("analyst"), "analyst")));
    const dialog = await openEditor();
    await tick("analyst");
    expect(dialog.textContent).toContain("Keep at least one role.");
    expect(
      (screen.getByTestId("edit-roles-save") as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it("is not edited by a person below any of their roles", async () => {
    await show(fakeApi(asha(direct("member", "owner"), "member")));
    await userEvent.click(screen.getByTestId("scope-member-asha-actions"));
    await screen.findByTestId("scope-member-asha-remove");
    expect(screen.queryByTestId("scope-member-asha-edit-roles")).toBeNull();
  });

  it("can be given a first role of their own when the others are inherited", async () => {
    const api = fakeApi(
      asha([{ role: "developer", origin: "org" }], "developer"),
    );
    await show(api);
    const dialog = await openEditor();
    expect(dialog.textContent).not.toContain("Keep at least one role.");
    await tick("analyst");
    await save();
    await waitFor(() => expect(api.changeRoles).toHaveBeenCalledTimes(1));
  });

  it("closes on a slow answer, and the page says to check the list", async () => {
    const api = fakeApi(asha(direct("admin", "analyst")));
    api.changeRoles.mockRejectedValueOnce(new ScopeMembersError("network"));
    await show(api);
    await openEditor();
    await tick("analyst");
    await save();
    expect(
      (await screen.findByTestId("scope-members-notice")).textContent,
    ).toContain("Check the list below");
    expect(screen.queryByTestId("edit-roles")).toBeNull();
  });

  it("asks again before lowering your own access, and says a refusal in words", async () => {
    const api = fakeApi(asha(direct("admin", "analyst")));
    api.changeRoles.mockRejectedValueOnce(
      new ScopeMembersError("confirm_lower_own_access", 409),
    );
    await show(api);
    await openEditor();
    await tick("analyst");
    await save();
    expect(
      (await screen.findByTestId("edit-roles-refusal")).textContent,
    ).toContain("lowers your own access");
    await save();
    await waitFor(() => expect(api.changeRoles).toHaveBeenCalledTimes(2));
    expect(api.changeRoles.mock.lastCall).toEqual([
      SCOPE,
      "asha",
      { changes: [{ op: "unassign", role: "analyst" }], confirm_lower: true },
    ]);
  });
});

describe("a cell with one role per person", () => {
  it("keeps the one-role menu", async () => {
    const old = ROLES.slice(0, 3).map((r): RoleDefinition => ({
      ...r,
      assign_via: undefined,
      effective_capabilities: undefined,
    }));
    await show(fakeApi(asha(direct("member"), "member"), old));
    expect(screen.queryByRole("tab", { name: "Roles" })).toBeNull();
    await userEvent.click(screen.getByTestId("scope-member-asha-actions"));
    await screen.findByTestId("scope-member-asha-role-viewer");
    expect(screen.queryByTestId("scope-member-asha-edit-roles")).toBeNull();
  });
});

describe("the platform, one role per person whatever its roles list says", () => {
  it("keeps the role menu, and an owner can still be invited", async () => {
    const api = fakeApi(asha(direct("member"), "member"));
    api.me.mockResolvedValue({
      ...ADMIN,
      scope: "platform",
      role_name: "owner",
    });
    await show(api, "platform");
    await userEvent.click(screen.getByTestId("scope-member-asha-actions"));
    await screen.findByTestId("scope-member-asha-role-admin");
    expect(screen.queryByTestId("scope-member-asha-edit-roles")).toBeNull();
    await userEvent.keyboard("{Escape}");
    await userEvent.click(screen.getByTestId("scope-members-invite"));
    const offered =
      await screen.findByTestId<HTMLSelectElement>("scope-invite-role");
    expect([...offered.options].map((o) => o.value)).toContain("owner");
  });
});

describe("the Roles tab of an app", () => {
  const openRoles = () =>
    userEvent.click(screen.getByRole("tab", { name: "Roles" }));

  it("shows which role allows each action, read when it opens", async () => {
    const api = fakeApi(asha(direct("member"), "member"));
    await show(api);
    expect(api.capabilityMenu).not.toHaveBeenCalled();
    await openRoles();
    const row = await screen.findByTestId("role-action-app.drawings.write");
    expect(api.capabilityMenu.mock.calls).toEqual([["takshaai", "acme"]]);
    expect(within(row).getByRole("rowheader").textContent).toBe(DRAWINGS);
    const heads = screen.getAllByRole("columnheader").map((h) => h.textContent);
    const cells = within(row)
      .getAllByRole("cell")
      .map((c) => c.textContent);
    expect(heads.slice(1).map((name, i) => [name, cells[i]])).toEqual([
      ["Viewer", "No"],
      ["Member", "No"],
      ["Admin", "Yes"],
      ["Owner", "Yes"],
      ["Developer", "No"],
      ["Analyst", "Yes"],
    ]);
  });

  it("says so when the app has not listed its actions, and offers a retry on a failure", async () => {
    const api = fakeApi(asha(direct("member"), "member"));
    api.capabilityMenu
      .mockRejectedValueOnce(new ScopeMembersError("network"))
      .mockRejectedValueOnce(
        new ScopeMembersError("unexpected", 404, "no_capability_menu"),
      );
    await show(api);
    await openRoles();
    await userEvent.click(
      await screen.findByRole("button", { name: "Try again" }),
    );
    expect(
      await screen.findByText(/has not listed its own actions yet/),
    ).toBeTruthy();
    expect(screen.getByTestId("role-action-scope.read")).toBeTruthy();
  });
});

describe("New role and Change, in the Roles tab", () => {
  const DEFINES = [...READ, "members.read", "members.invite", "roles.define", "app.drawings.write"]; // prettier-ignore
  const ROLES_HERE = ROLES.map((r) =>
    r.name === "analyst" ? { ...r, version: 3 } : { ...r, read_only: true },
  );
  const api = (me: Me) => {
    const fake = fakeApi(asha(direct("member"), "member"), ROLES_HERE);
    fake.me.mockResolvedValue(me);
    return fake;
  };
  const open = async (fake: ScopeMembersApi, orgScope?: string) => {
    await show(fake, SCOPE, orgScope);
    await userEvent.click(screen.getByRole("tab", { name: "Roles" }));
    await screen.findByTestId("role-action-app.drawings.write");
  };
  const appAdmin: Me = { ...ADMIN, capabilities: DEFINES };

  it("the app's own admin makes a role from a typed name and plain actions", async () => {
    const fake = api(appAdmin);
    await open(fake);
    await userEvent.click(await screen.findByTestId("roles-new"));
    const form = screen.getByTestId("role-editor");
    expect(form.textContent).not.toContain("app.drawings.write");
    await userEvent.type(
      screen.getByTestId("role-editor-name"),
      "Quality Lead",
    );
    await userEvent.click(within(form).getByLabelText(DRAWINGS));
    await userEvent.click(screen.getByTestId("role-editor-save"));
    expect((await screen.findByTestId("roles-notice")).textContent).toContain(
      "The role Quality-lead is saved.",
    );
    expect(fake.putRole.mock.calls).toEqual([
      [
        SCOPE,
        "quality-lead",
        {
          base: "member",
          capabilities: ["app.drawings.write"],
          expected_version: 0,
        },
      ],
    ]);
    expect(screen.queryByTestId("role-editor")).toBeNull();
    expect(fake.roles.mock.calls.length).toBeGreaterThan(1);
  });

  it("changes only the roles made here, with the version it read", async () => {
    const fake = api(appAdmin);
    await open(fake);
    await userEvent.click(await screen.findByTestId("roles-change-analyst"));
    for (const name of ["viewer", "admin", "owner", "developer"])
      expect(screen.queryByTestId(`roles-change-${name}`)).toBeNull();
    await userEvent.click(screen.getByTestId("role-editor-save"));
    await waitFor(() =>
      expect(fake.putRole.mock.calls[0]?.[2].expected_version).toBe(3),
    );
  });

  it("is not offered without roles.define, in the app or the organisation", async () => {
    const fake = api({ ...ADMIN, capabilities: ["members.read"] });
    await open(fake);
    expect(screen.queryByTestId("roles-new")).toBeNull();
    expect(screen.queryByTestId("roles-change-analyst")).toBeNull();
  });

  it("an admin of the organisation has it, whatever their role in the app", async () => {
    const fake = api({ ...ADMIN, capabilities: ["members.read"] });
    fake.me.mockImplementation((async (scope: string) =>
      scope === "org:acme"
        ? { ...ADMIN, scope, capabilities: [...READ, "roles.define"] }
        : { ...ADMIN, capabilities: ["members.read"] }) as never);
    await open(fake, "org:acme");
    await userEvent.click(await screen.findByTestId("roles-new"));
    const form = screen.getByTestId("role-editor");
    const box = within(form).getByLabelText<HTMLInputElement>(DRAWINGS);
    expect(box.disabled).toBe(false);
  });

  it("never offers to change a role above your own", async () => {
    const fake = api({ ...appAdmin, capabilities: ["members.read", "roles.define", ...READ] }); // prettier-ignore
    await open(fake);
    await screen.findByTestId("roles-new");
    expect(screen.queryByTestId("roles-change-analyst")).toBeNull();
  });

  it("keeps the form on a refusal, and starts again when someone else changed the role", async () => {
    const fake = api(appAdmin);
    fake.putRole
      .mockRejectedValueOnce(new ScopeMembersError("above_own_role", 422))
      .mockRejectedValueOnce(new ScopeMembersError("version_conflict", 409));
    await open(fake);
    await userEvent.click(await screen.findByTestId("roles-change-analyst"));
    await userEvent.click(screen.getByTestId("role-editor-save"));
    expect((await screen.findByTestId("roles-notice")).textContent).toContain(
      "above your own",
    );
    await userEvent.click(screen.getByTestId("role-editor-save"));
    await waitFor(() => expect(screen.queryByTestId("role-editor")).toBeNull());
    expect(screen.getByTestId("roles-notice").textContent).toContain(
      "Someone else changed this",
    );
  });

  it("an action that changes data is not given to a role that starts as Viewer", async () => {
    await open(api(appAdmin));
    await userEvent.click(await screen.findByTestId("roles-new"));
    const form = screen.getByTestId("role-editor");
    await userEvent.type(screen.getByTestId("role-editor-name"), "checker");
    await userEvent.click(within(form).getByLabelText(DRAWINGS));
    await userEvent.selectOptions(screen.getByTestId("role-editor-base"), "viewer"); // prettier-ignore
    expect(screen.getByTestId("role-editor-problems").textContent).toContain(
      "the role must start as Member",
    );
    expect(
      screen.getByTestId<HTMLButtonElement>("role-editor-save").disabled,
    ).toBe(true);
  });

  it("an admin of the organisation who is not in the app also changes its roles", async () => {
    const fake = api(appAdmin);
    fake.me.mockImplementation((async (scope: string) => {
      if (scope !== "org:acme") throw new ScopeMembersError("not_member", 404);
      return {
        ...ADMIN,
        scope,
        capabilities: [...READ, "members.read", "roles.define"],
      };
    }) as never);
    await open(fake, "org:acme");
    expect(await screen.findByTestId("roles-change-analyst")).toBeTruthy();
  });

  it("the owner of the organisation may make an owner role, whatever they are in the app", async () => {
    const fake = api(appAdmin);
    fake.me.mockImplementation((async (scope: string) =>
      scope === "org:acme"
        ? { ...ADMIN, scope, capabilities: [...DEFINES, "owners.manage"] }
        : appAdmin) as never);
    await open(fake, "org:acme");
    await waitFor(() =>
      expect(fake.me.mock.calls.flat()).toContain("org:acme"),
    );
    await userEvent.click(await screen.findByTestId("roles-new"));
    const base = screen.getByTestId<HTMLSelectElement>("role-editor-base");
    expect(Array.from(base.options, (o) => o.value)).toContain("owner");
  });

  it("a role with an action the app no longer has can be opened and repaired", async () => {
    const fake = api(appAdmin);
    fake.roles.mockResolvedValue(
      ROLES_HERE.map((r) =>
        r.name === "analyst"
          ? {
              ...r,
              capabilities: [...r.capabilities, "app.gone.write"],
              effective_capabilities: [
                ...(r.effective_capabilities ?? []),
                "app.gone.write",
              ],
            }
          : r,
      ),
    );
    await open(fake);
    await userEvent.click(await screen.findByTestId("roles-change-analyst"));
    expect(screen.getByTestId("role-cap-app.gone.write")).toBeTruthy();
  });

  it("a save in progress cannot be cancelled or sent twice", async () => {
    const fake = api(appAdmin);
    fake.putRole.mockReturnValue(new Promise(() => undefined));
    await open(fake);
    await userEvent.click(await screen.findByTestId("roles-change-analyst"));
    await userEvent.click(screen.getByTestId("role-editor-save"));
    for (const name of ["Cancel", "Save a new version"])
      expect(
        screen.getByRole<HTMLButtonElement>("button", { name }).disabled,
      ).toBe(true);
  });

  it("says at once that developer is a built-in name, listed here or not", async () => {
    const fake = api(appAdmin);
    fake.roles.mockResolvedValue(
      ROLES_HERE.filter((r) => r.name !== "developer"),
    );
    await open(fake);
    await userEvent.click(await screen.findByTestId("roles-new"));
    await userEvent.type(screen.getByTestId("role-editor-name"), "Developer");
    expect(screen.getByTestId("role-editor-problems").textContent).toContain(
      "is a built-in role",
    );
  });
});
