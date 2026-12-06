import { describe, expect, it } from "vitest";

import type { CapabilityMenu } from "./role-contract";
import {
  type DraftContext,
  draftProblems,
  isBaseRoleName,
  roleChanges,
  unknownCapabilities,
} from "./role-rules";
import type { Me, RoleDefinition } from "./scope-contract";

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
  starter_roles: [],
};
const ME: Me = {
  scope: "app:acme:pharma_qr",
  role_name: "admin",
  capabilities: ["members.read", "roles.define", "app.picking.write"],
};
const CTX: DraftContext = {
  menu: MENU,
  me: ME,
  actorBase: "admin",
  existingNames: ["viewer", "member", "admin", "owner", "picker"],
  isNew: true,
};
const draft = (over: object = {}) => ({
  name: "packer",
  base: "member" as const,
  capabilities: ["app.picking.write"],
  ...over,
});
const codes = (over: object = {}, ctx: Partial<DraftContext> = {}) =>
  draftProblems(draft(over), { ...CTX, ...ctx }).map((p) => p.code);

describe("draftProblems: every refusal is named, none is guessed", () => {
  it("accepts a valid new role", () => {
    expect(codes()).toEqual([]);
  });

  it("refuses a bad name, a base role's name, and a name in use", () => {
    expect(codes({ name: "Packer!" })).toEqual(["invalid_name"]);
    expect(codes({ name: "admin" })).toEqual(["base_role_read_only"]);
    expect(codes({ name: "picker" })).toEqual(["name_in_use"]);
  });

  it("refuses a base above the composer's own", () => {
    expect(codes({ base: "owner" })).toEqual(["above_own_role"]);
  });

  it("refuses an unknown base role", () => {
    expect(codes({ base: "root" })).toEqual(["unknown_role"]);
  });

  it("refuses a capability the app's menu does not contain", () => {
    expect(codes({ capabilities: ["app.ghost.write"] })).toEqual([
      "unknown_capability",
    ]);
  });

  it("refuses a capability the composer does not hold", () => {
    expect(codes({ capabilities: ["app.inventory.write"] })).toEqual([
      "not_held",
    ]);
  });

  it("does not check the name of an existing role being edited", () => {
    expect(codes({ name: "picker" }, { isNew: false })).toEqual([]);
  });
});

describe("helpers", () => {
  it("knows the base roles' names", () => {
    expect(isBaseRoleName("owner")).toBe(true);
    expect(isBaseRoleName("picker")).toBe(false);
  });

  it("names the capabilities of a stored role that the menu no longer has", () => {
    const role: RoleDefinition = {
      scope: "app:acme:pharma_qr",
      name: "picker",
      base: "member",
      capabilities: ["app.picking.write", "app.old.write"],
      version: 2,
      updated_by: "sub-a",
      updated_at: "2026-12-04T00:00:00Z",
    };
    expect(unknownCapabilities(role, MENU)).toEqual(["app.old.write"]);
  });

  it("describes a change for the confirmation", () => {
    expect(
      roleChanges(
        { base: "member", capabilities: ["app.a", "app.b"] },
        { base: "admin", capabilities: ["app.b", "app.c"] },
      ),
    ).toEqual({
      base: ["member", "admin"],
      added: ["app.c"],
      removed: ["app.a"],
    });
    expect(
      roleChanges(null, { base: "viewer", capabilities: ["app.a"] }),
    ).toEqual({ base: [null, "viewer"], added: ["app.a"], removed: [] });
  });
});
