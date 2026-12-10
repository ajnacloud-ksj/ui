import { describe, expect, it } from "vitest";

import type { Me, Membership, RoleDefinition } from "./scope-contract";
import {
  assignableRoles,
  can,
  checkScope,
  leastRole,
  orgScopeFor,
  pickScope,
  roleRank,
  sameOrgScope,
  ScopeContractError,
  scopeParts,
  stepUpFresh,
  validateMembers,
} from "./scope-rules";

const role = (name: string, base: RoleDefinition["base"]): RoleDefinition => ({
  scope: "org:acme",
  name,
  base,
  capabilities: [],
  version: 1,
  updated_by: "sub-a",
  updated_at: "2026-12-04T00:00:00Z",
});
const ROLES = [
  role("owner", "owner"),
  role("viewer", "viewer"),
  role("admin", "admin"),
  role("member", "member"),
];
const me = (capabilities: string[], step_up_until?: number): Me => ({
  scope: "org:acme",
  role_name: "admin",
  capabilities,
  step_up_until,
});

describe("checkScope: checks a received id, never builds one", () => {
  it.each([
    ["platform", "platform"],
    ["org:acme", "org"],
    ["app:acme:pharma_qr", "app"],
  ])("accepts %s", (raw, kind) => {
    expect(checkScope(raw)).toBe(kind);
  });

  it.each(["", "tenant:acme", "org:", "org:Acme", "app:acme", "org:a:b"])(
    "refuses %j as unknown_scope",
    (raw) => {
      expect(() => checkScope(raw)).toThrow(ScopeContractError);
    },
  );
});

describe("scopeParts: reads a received id", () => {
  it("gives the org and the app namespace", () => {
    expect(scopeParts("app:acme:pharma_qr")).toEqual({
      kind: "app",
      org: "acme",
      appNs: "pharma_qr",
    });
    expect(scopeParts("org:acme")).toEqual({ kind: "org", org: "acme" });
    expect(scopeParts("platform")).toEqual({ kind: "platform" });
  });
});

describe("pickScope", () => {
  const scopes = [
    { scope: "org:acme", kind: "org" as const, label: "Acme" },
    {
      scope: "app:acme:pharma_qr",
      kind: "app" as const,
      label: "Pharma QR",
      app_name: "pharma-qr",
    },
  ];

  it("finds an app by its NAME and returns the backend's id", () => {
    expect(
      pickScope(scopes, { kind: "app", org: "acme", app: "pharma-qr" })?.scope,
    ).toBe("app:acme:pharma_qr");
  });

  it("checks the org in the id itself, not only the server's filter", () => {
    const other = [
      { scope: "org:globex", kind: "org" as const, label: "Globex" },
      {
        scope: "app:globex:pharma_qr",
        kind: "app" as const,
        label: "Pharma QR",
        app_name: "pharma-qr",
      },
    ];
    expect(pickScope(other, { kind: "org", org: "acme" })).toBeUndefined();
    expect(
      pickScope(other, { kind: "app", org: "acme", app: "pharma-qr" }),
    ).toBeUndefined();
  });

  it("skips a listed entry whose id is malformed or of another kind", () => {
    expect(
      pickScope([{ scope: "tenant:acme", kind: "org", label: "x" }], {
        kind: "org",
        org: "acme",
      }),
    ).toBeUndefined();
    expect(
      pickScope([{ scope: "app:acme:x", kind: "org", label: "x" }], {
        kind: "org",
        org: "acme",
      }),
    ).toBeUndefined();
  });

  it("finds nothing for an unlisted place (no guess)", () => {
    expect(pickScope(scopes, { kind: "platform" })).toBeUndefined();
    expect(
      pickScope(scopes, { kind: "app", org: "acme", app: "pharma_qr" }),
    ).toBeUndefined();
  });
});

describe("roles", () => {
  it("ranks the base roles least first and refuses an unknown base", () => {
    expect(
      (["viewer", "member", "admin", "owner"] as const).map(roleRank),
    ).toEqual([0, 1, 2, 3]);
    expect(() => roleRank("root" as never)).toThrow(ScopeContractError);
  });

  it("offers nothing above the actor's own base role", () => {
    expect(
      assignableRoles("admin", ROLES)
        .map((r) => r.name)
        .sort(),
    ).toEqual(["admin", "member", "viewer"]);
    expect(assignableRoles("viewer", ROLES).map((r) => r.name)).toEqual([
      "viewer",
    ]);
  });

  it("preselects the least role", () => {
    expect(leastRole(ROLES)?.name).toBe("viewer");
    expect(leastRole([])).toBeUndefined();
  });
});

describe("can(): a capability test, never a role name", () => {
  it("is true only for a listed capability", () => {
    expect(can(me(["members.read"]), "members.read")).toBe(true);
    expect(can(me(["members.read"]), "members.invite")).toBe(false);
    expect(can(null, "members.read")).toBe(false);
  });
});

describe("validateMembers", () => {
  const member = (sub: string, role_name: string, status = "active") =>
    ({
      scope: "org:acme",
      sub,
      email: `${sub}@example.test`,
      role_name,
      status,
      granted_by: "sub-a",
      granted_at: "2026-12-04T00:00:00Z",
    }) as Membership;

  it("names each unknown role and status; known members pass", () => {
    expect(
      validateMembers(
        [
          member("ana", "member"),
          member("zed", "super_admin"),
          member("bo", "viewer", "locked"),
        ],
        ROLES,
      ),
    ).toEqual([
      { sub: "zed", problem: "unknown_role", value: "super_admin" },
      { sub: "bo", problem: "unknown_status", value: "locked" },
    ]);
  });
});

describe("stepUpFresh", () => {
  it("is true only before the window ends, and false without one", () => {
    expect(stepUpFresh(me([], 100), 99)).toBe(true);
    expect(stepUpFresh(me([], 100), 100)).toBe(false);
    expect(stepUpFresh(me([]), 1)).toBe(false);
  });
});

describe("orgScopeFor: the one built id (the org's own), checked by sameOrgScope", () => {
  it("builds org:<org>, and scopeParts reads it back", () => {
    for (const org of ["acme", "a", "acme-nurseries", "x9", "a".repeat(63)]) {
      const id = orgScopeFor(org);
      expect(id).toBe(`org:${org}`);
      expect(scopeParts(id)).toEqual({ kind: "org", org });
    }
  });

  it("refuses a slug the grammar does not allow, by name", () => {
    for (const bad of [
      "",
      "Acme",
      "-acme",
      "acme:x",
      "ac me",
      "acme_1",
      "a".repeat(64),
      "org:acme",
    ]) {
      expect(() => orgScopeFor(bad)).toThrow(ScopeContractError);
    }
  });

  it("sameOrgScope: same, other, or none; never a guess", () => {
    const entry = (scope: string) => ({
      scope,
      kind: scopeParts(scope).kind,
      label: scope,
    });
    const built = orgScopeFor("acme");
    expect(sameOrgScope(built, [entry("org:acme"), entry("app:acme:pm")])).toBe(
      "same",
    );
    expect(sameOrgScope(built, [entry("org:other")])).toBe("other");
    expect(sameOrgScope(built, [entry("app:acme:pm")])).toBe("none");
    expect(sameOrgScope(built, [])).toBe("none");
    expect(sameOrgScope(built, [entry("org:acme"), entry("org:other")])).toBe(
      "other",
    );
  });
});
