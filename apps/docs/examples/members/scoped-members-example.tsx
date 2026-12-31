"use client";

import {
  type Membership,
  type RoleDefinition,
  ScopedMembers,
  type ScopeEntry,
  type ScopeMembersApi,
} from "@ajnacloud/ui/members";

/** Sample data in the browser: no server. The clock is fixed so the times do not move. */
const NOW = Date.parse("2026-12-10T12:00:00Z") / 1000;
const DAY = 86_400;
const iso = (s: number) => new Date(s * 1000).toISOString();
const ORG = "org:acme";
const PM = "app:acme:plant_manager";
const TAKSHA = "app:acme:taksha_ai";

const SCOPES: ScopeEntry[] = [
  { scope: ORG, kind: "org", label: "Acme Nurseries" },
  { scope: PM, kind: "app", label: "Plant Manager", app_name: "plant-manager" },
  { scope: TAKSHA, kind: "app", label: "Taksha AI", app_name: "taksha-ai" },
];

const READ = ["scope.read"];
const WRITE = [...READ, "data.write"];
const MANAGE = [...WRITE, "members.invite", "audit.read", "app.orders.write"];

/** Each role says where it is given and everything it allows. */
const ROLES = [
  { name: "viewer", base: "viewer", via: "members", allows: READ },
  { name: "member", base: "member", via: "members", allows: WRITE },
  {
    name: "picker",
    base: "member",
    via: "members",
    allows: [...WRITE, "app.orders.write"],
  },
  { name: "admin", base: "admin", via: "members", allows: MANAGE },
  { name: "owner", base: "owner", via: "owner", allows: MANAGE },
] as const;

const roles = (scope: string): RoleDefinition[] =>
  ROLES.filter((r) => scope !== ORG || r.name !== "picker").map((r) => ({
    scope,
    name: r.name,
    base: r.base,
    capabilities: [],
    assign_via: r.via,
    effective_capabilities: [...r.allows],
    version: 1,
    updated_by: "s-asha",
    updated_at: "2026-09-01T00:00:00Z",
  }));

const person = (
  scope: string,
  sub: string,
  name: string,
  more: Partial<Membership> = {},
): Membership => ({
  scope,
  sub,
  name,
  email: `${name
    .toLowerCase()
    .replace(/[^a-z ]/g, "")
    .replace(" ", ".")}@acme.example`,
  role_name: "member",
  status: "active",
  granted_by: "s-asha",
  granted_at: iso(NOW - 12 * DAY),
  ...more,
});

const MEMBERS: Record<string, Membership[]> = {
  [ORG]: [
    person(ORG, "s-asha", "Asha Verma", {
      role_name: "owner",
      granted_at: iso(NOW - 92 * DAY),
    }),
    person(ORG, "s-ravi", "Ravi Kumar", {
      role_name: "admin",
      granted_at: iso(NOW - 42 * DAY),
    }),
    person(ORG, "s-meera", "Meera Iyer"),
    person(ORG, "s-kiran", "Kiran Rao", {
      role_name: "viewer",
      status: "suspended",
      granted_by: "s-ravi",
      granted_at: iso(NOW - 5 * DAY),
    }),
    person(ORG, "s-sam", "Sam DSouza", {
      status: "invited",
      granted_by: "s-ravi",
      granted_at: iso(NOW - 3 * 3600),
      invite_expires_at: NOW + 6 * DAY + 3600,
    }),
  ],
  [PM]: [
    person(PM, "s-asha", "Asha Verma", {
      role_name: "admin",
      added: "org_owner",
      granted_at: iso(NOW - 20 * DAY),
    }),
    person(PM, "s-meera", "Meera Iyer", {
      roles: [
        { role: "member", origin: "direct" },
        { role: "picker", origin: "direct" },
      ],
      granted_by: "s-ravi",
      granted_at: iso(NOW - 8 * DAY),
    }),
    person(PM, "s-dev", "Dev Patel", { granted_at: iso(NOW - 9 * DAY) }),
    person(PM, "s-kiran", "Kiran Rao", {
      role_name: "viewer",
      status: "suspended",
      granted_by: "s-ravi",
      granted_at: iso(NOW - 5 * DAY),
    }),
    person(PM, "s-sam", "Sam DSouza", {
      role_name: "viewer",
      status: "invited",
      granted_by: "s-ravi",
      granted_at: iso(NOW - 90 * 60),
      invite_expires_at: NOW + 6 * DAY + 3600,
    }),
  ],
  [TAKSHA]: [],
};

const api: ScopeMembersApi = {
  scopes: async () => SCOPES,
  me: async (scope: string) => ({
    scope,
    role_name: "owner",
    capabilities: [
      "members.read",
      "members.invite",
      "members.role.assign",
      "members.suspend",
      "members.remove",
      "audit.read",
    ],
    step_up_until: NOW + 3600,
    sub: "s-asha",
  }),
  members: async (scope: string) => MEMBERS[scope] ?? [],
  roles: async (scope: string) => roles(scope),
  audit: async (scope: string, cursor?: string) =>
    cursor
      ? {
          entries: [
            {
              at: iso(NOW - 40 * DAY),
              actor: "s-asha",
              actor_name: "Asha Verma",
              action: "member.remove",
              scope,
              target: "s-old",
              target_email: "old.member@acme.example",
            },
          ],
        }
      : {
          entries: [
            {
              at: iso(NOW - 5 * 60),
              actor: "s-ravi",
              actor_email: "ravi.kumar@acme.example",
              actor_name: "Ravi Kumar",
              action: "member.invite",
              scope,
              target: "s-sam",
              after: { role_name: "member", status: "invited" },
            },
            {
              at: iso(NOW - 70 * 60),
              actor: "s-ravi",
              actor_email: "ravi.kumar@acme.example",
              actor_name: "Ravi Kumar",
              action: "member.role",
              scope,
              target: "s-meera",
              before: { role_name: "viewer", status: "active" },
              after: { role_name: "member", status: "active", via: "org" },
            },
            {
              at: iso(NOW - DAY + 3 * 3600),
              actor: "s-ravi",
              actor_email: "ravi.kumar@acme.example",
              actor_name: "Ravi Kumar",
              action: "member.suspend",
              scope,
              target: "s-kiran",
              before: { role_name: "viewer", status: "active" },
              after: { role_name: "viewer", status: "suspended" },
            },
            {
              at: iso(NOW - 12 * DAY),
              actor: "s-asha",
              action: "role.define",
              scope,
              target: "approver",
              after: {
                base: "member",
                capabilities: ["a", "b", "c"],
                version: 1,
              },
            },
          ],
          next: "older",
        },
  invite: async () => {
    throw new Error("This example has no server.");
  },
  changeRole: async () => {
    throw new Error("This example has no server.");
  },
  changeRoles: async () => {
    throw new Error("This example has no server.");
  },
  setStatus: async () => {
    throw new Error("This example has no server.");
  },
  remove: async () => undefined,
  accept: async () => undefined,
  roleVersions: async () => [],
  putRole: async () => {
    throw new Error("This example has no server.");
  },
  capabilityMenu: async () => ({
    capabilities: [
      { name: "app.orders.write", label: "Create and pick orders" },
    ],
  }),
} as unknown as ScopeMembersApi;

/** The org's Members page (place "org"). */
export function ScopedMembersOrgExample() {
  return (
    <ScopedMembers
      api={api}
      place={{ kind: "org", org: "acme" }}
      nowSeconds={() => NOW}
    />
  );
}

/** An app's Members page (place "app"), with the host's trail and picture. */
export function ScopedMembersAppExample() {
  return (
    <ScopedMembers
      api={api}
      place={{ kind: "app", org: "acme", app: "plant-manager" }}
      breadcrumb={
        <ol className="m-0 flex list-none gap-2 p-0 text-sm">
          <li>
            <a href="#apps">Apps</a> /
          </li>
          <li>
            <a href="#plant-manager">Plant Manager</a> /
          </li>
          <li aria-current="page">Members</li>
        </ol>
      }
      media={
        <span className="rounded-ajna-base flex size-12 items-center justify-center bg-[#1f6f43] text-xl font-bold text-white">
          P
        </span>
      }
      nowSeconds={() => NOW}
    />
  );
}
