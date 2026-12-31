/**
 * One /me read per scope per page load (record 2, row 4.4: the org /me was read three times in
 * one load of /org/apps/<app>/members: the host's gate, the screen, and the reload after an
 * invite). The host passes the answers it already read; a member change re-reads the members,
 * never /me; only an accept re-reads the app's own /me.
 */
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { type ScopeMembersApi, ScopeMembersError } from "./scope-api";
import type {
  KnownAnswer,
  Me,
  Membership,
  RoleDefinition,
  ScopeEntry,
} from "./scope-contract";
import { ScopeMembersScreen } from "./scope-members-screen";
import { ScopedMembers } from "./scoped-members";

const APP = "app:acme:plantmanager";
const ORG = "org:acme";
const NOW = 1_800_000_000;
const MANAGE = [
  "members.read",
  "members.invite",
  "members.role.assign",
  "members.remove",
];
const roles: RoleDefinition[] = ["viewer", "member", "admin", "owner"].map(
  (name) => ({
    scope: APP,
    name,
    base: name as RoleDefinition["base"],
    capabilities: [],
    version: 1,
    updated_by: "sub-a",
    updated_at: "2026-12-09T00:00:00Z",
  }),
);
const orgOwner: Me = {
  scope: ORG,
  role_name: "owner",
  capabilities: MANAGE,
  step_up_until: NOW + 600,
};
const orgMember: Me = {
  scope: ORG,
  role_name: "member",
  capabilities: [],
  step_up_until: NOW + 600,
};
const ana: Membership = {
  scope: APP,
  sub: "ana",
  email: "ana@example.test",
  role_name: "member",
  status: "active",
  granted_by: "sub-a",
  granted_at: "2026-12-09T00:00:00Z",
};

function fakeApi(org: Me, appMember: { now: boolean }) {
  const api = {
    scopes: vi.fn(),
    me: vi.fn(async (scope: string): Promise<Me> => {
      if (scope === ORG) return org;
      if (!appMember.now) throw new ScopeMembersError("not_member", 404);
      return {
        scope: APP,
        role_name: "admin",
        capabilities: MANAGE,
        step_up_until: NOW + 600,
      };
    }),
    members: vi.fn(async () => [ana]),
    roles: vi.fn(async () => roles),
    audit: vi.fn(async () => ({ entries: [], next: null })),
    invite: vi.fn(async () => ({
      ...ana,
      sub: "me",
      status: "invited" as const,
    })),
    changeRole: vi.fn(async () => ana),
    changeRoles: vi.fn(),
    setStatus: vi.fn(async () => ana),
    remove: vi.fn(async () => undefined),
    roleVersions: vi.fn(),
    putRole: vi.fn(),
    capabilityMenu: vi.fn(),
    accept: vi.fn(async () => {
      appMember.now = true;
      return { ...ana, sub: "me" };
    }),
  };
  return api as unknown as ScopeMembersApi & typeof api;
}

const meCalls = (api: { me: ReturnType<typeof vi.fn> }, scope: string) =>
  api.me.mock.calls.filter(([s]) => s === scope).length;

async function show(api: ScopeMembersApi, known?: KnownAnswer[]) {
  render(
    <ScopeMembersScreen
      api={api}
      scope={APP}
      label="Plant Manager"
      orgScope={ORG}
      knownMe={known}
      nowSeconds={() => NOW}
    />,
  );
  await waitFor(() =>
    expect(screen.queryByText("Loading members…")).toBeNull(),
  );
}

async function inviteSomeone() {
  await userEvent.click(screen.getByTestId("scope-members-invite"));
  await userEvent.type(
    screen.getByTestId("scope-invite-email"),
    "me@example.test",
  );
  await userEvent.selectOptions(
    screen.getByTestId("scope-invite-role"),
    "owner",
  );
  await userEvent.selectOptions(screen.getByTestId("scope-invite-days"), "7");
  await userEvent.click(screen.getByTestId("scope-invite-submit"));
  await userEvent.click(await screen.findByTestId("scope-members-confirm-ok"));
}

describe("one /me read per scope per load", () => {
  it("the org answer the host already read is used, never read again", async () => {
    const api = fakeApi(orgOwner, { now: false });
    await show(api, [orgOwner]);
    expect(screen.getByTestId("scope-members-via-org")).toBeTruthy();
    expect(meCalls(api, ORG)).toBe(0);
    expect(meCalls(api, APP)).toBe(1);
  });

  it("without a host answer the org scope is read once", async () => {
    const api = fakeApi(orgOwner, { now: false });
    await show(api);
    expect(meCalls(api, ORG)).toBe(1);
    expect(meCalls(api, APP)).toBe(1);
  });

  it("an invite re-reads the members, never /me (the 4.4 load: was 5 /me, now 1)", async () => {
    const api = fakeApi(orgOwner, { now: false });
    await show(api, [orgOwner]);
    await inviteSomeone();
    await waitFor(() => expect(api.members).toHaveBeenCalledTimes(2));
    expect(api.invite).toHaveBeenCalledTimes(1);
    expect(meCalls(api, ORG)).toBe(0);
    expect(meCalls(api, APP)).toBe(1);
  });

  it("an accept re-reads the app's own /me once, and the org never", async () => {
    const api = fakeApi(orgOwner, { now: false });
    await show(api, [orgOwner]);
    await userEvent.click(screen.getByTestId("scope-members-accept"));
    await screen.findByTestId("scope-members-accepted");
    await waitFor(() => expect(meCalls(api, APP)).toBe(2));
    expect(meCalls(api, ORG)).toBe(0);
  });

  it("the invited member's page: one app /me on load, one after the accept, the org never", async () => {
    const api = fakeApi(orgMember, { now: false });
    await show(api, [orgMember]);
    expect(screen.getByTestId("scope-members-accept-hint")).toBeTruthy();
    await userEvent.click(screen.getByTestId("scope-members-accept"));
    await screen.findByTestId("scope-members-accepted");
    await waitFor(() => expect(meCalls(api, APP)).toBe(2));
    expect(meCalls(api, ORG)).toBe(0);
  });

  it("a host answer for another scope is never used for this one", async () => {
    const api = fakeApi(orgOwner, { now: false });
    await show(api, [{ ...orgOwner, scope: "org:other" }]);
    expect(meCalls(api, ORG)).toBe(1);
  });

  it("on the org's own page the host's answer is the screen's answer (no /me read)", async () => {
    const api = fakeApi(orgOwner, { now: true });
    render(
      <ScopeMembersScreen
        api={api}
        scope={ORG}
        label="Acme"
        knownMe={[orgOwner]}
        nowSeconds={() => NOW}
      />,
    );
    await waitFor(() =>
      expect(screen.queryByText("Loading members…")).toBeNull(),
    );
    expect(api.me).not.toHaveBeenCalled();
    await inviteSomeone();
    await waitFor(() => expect(api.members).toHaveBeenCalledTimes(2));
    expect(api.me).not.toHaveBeenCalled();
  });

  it("a host that passes nothing: each scope read once, and an invite reads no /me", async () => {
    const api = fakeApi(orgOwner, { now: false });
    await show(api);
    await inviteSomeone();
    await waitFor(() => expect(api.members).toHaveBeenCalledTimes(2));
    expect(meCalls(api, ORG)).toBe(1);
    expect(meCalls(api, APP)).toBe(1);
  });

  it("a remove (maybe the caller itself) re-reads the caller's own /me once; the host's org answer stays", async () => {
    const api = fakeApi(orgOwner, { now: true });
    await show(api, [orgOwner]);
    expect(meCalls(api, APP)).toBe(1);
    await userEvent.click(screen.getByTestId("scope-member-ana-actions"));
    await userEvent.click(await screen.findByTestId("scope-member-ana-remove"));
    await userEvent.click(
      await screen.findByTestId("scope-members-confirm-ok"),
    );
    await waitFor(() => expect(api.remove).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(meCalls(api, APP)).toBe(2));
    expect(meCalls(api, ORG)).toBe(0);
  });

  it("on the org's own page a remove re-reads the org /me (the host's answer may be stale now)", async () => {
    const api = fakeApi(orgOwner, { now: true });
    api.members = vi.fn(async () => [{ ...ana, scope: ORG }]);
    render(
      <ScopeMembersScreen
        api={api}
        scope={ORG}
        label="Acme"
        knownMe={[orgOwner]}
        nowSeconds={() => NOW}
      />,
    );
    await screen.findByTestId("scope-member-ana-actions");
    expect(api.me).not.toHaveBeenCalled();
    await userEvent.click(screen.getByTestId("scope-member-ana-actions"));
    await userEvent.click(await screen.findByTestId("scope-member-ana-remove"));
    await userEvent.click(
      await screen.findByTestId("scope-members-confirm-ok"),
    );
    await waitFor(() => expect(meCalls(api, ORG)).toBe(1));
  });

  it("ScopedMembers passes the host's answers through (the portal's app Members page)", async () => {
    const api = fakeApi(orgOwner, { now: false });
    api.scopes = vi.fn(async (): Promise<ScopeEntry[]> => [
      { scope: ORG, kind: "org", label: "Acme" },
      {
        scope: APP,
        kind: "app",
        label: "Plant Manager",
        app_name: "plantmanager",
      },
    ]);
    render(
      <ScopedMembers
        api={api}
        place={{ kind: "app", org: "acme", app: "plantmanager" }}
        knownMe={[orgOwner]}
        nowSeconds={() => NOW}
      />,
    );
    await screen.findByTestId("scope-members-via-org");
    expect(meCalls(api, ORG)).toBe(0);
    expect(meCalls(api, APP)).toBe(1);
  });

  it("the refused-org guest: the host's refusal is used, the org never asked (gate 1 + 2 = 3)", async () => {
    const api = fakeApi(orgMember, { now: false });
    await show(api, [
      { scope: ORG, refused: new ScopeMembersError("not_member", 404) },
    ]);
    expect(screen.getByTestId("scope-members-accept-hint")).toBeTruthy();
    expect(meCalls(api, ORG)).toBe(0);
    await userEvent.click(screen.getByTestId("scope-members-accept"));
    await screen.findByTestId("scope-members-accepted");
    await waitFor(() => expect(meCalls(api, APP)).toBe(2));
    expect(meCalls(api, ORG)).toBe(0);
  });

  it("a known refusal of the screen's OWN scope is read again after an accept", async () => {
    const api = fakeApi(orgMember, { now: false });
    await show(api, [
      { scope: ORG, refused: new ScopeMembersError("not_member", 404) },
      { scope: APP, refused: new ScopeMembersError("not_member", 404) },
    ]);
    expect(meCalls(api, APP)).toBe(0);
    await userEvent.click(screen.getByTestId("scope-members-accept"));
    await screen.findByTestId("scope-members-accepted");
    await waitFor(() => expect(meCalls(api, APP)).toBe(1));
  });

  it("the via-org state says both steps and shows the accept hint with the button", async () => {
    const api = fakeApi(orgOwner, { now: false });
    await show(api, [orgOwner]);
    const banner =
      screen.getByTestId("scope-members-via-org").textContent ?? "";
    expect(banner).toContain("1. Invite yourself with a role.");
    expect(banner).toContain('2. Press "Accept the invitation".');
    expect(banner).not.toContain("To use it, invite yourself");
    expect(screen.getByTestId("scope-members-accept-hint").textContent).toBe(
      "If you have been invited to Plant Manager, press Accept the invitation to start.",
    );
    expect(screen.getByTestId("scope-members-accept")).toBeTruthy();
  });
});

/**
 * One GET /v1/scopes per page load (portal-page-speed.md fix B: the portal's nav reads it and
 * the Members screen read it again, about 1.4 s per Members view). The host passes the list it
 * holds; the screen reads it only when the host gives none for this org.
 */
describe("one /v1/scopes read per load", () => {
  const list: ScopeEntry[] = [
    { scope: ORG, kind: "org", label: "Acme" },
    {
      scope: APP,
      kind: "app",
      label: "Plant Manager",
      app_name: "plantmanager",
    },
  ];
  const withScopes = () => {
    const api = fakeApi(orgOwner, { now: false });
    api.scopes = vi.fn(async (): Promise<ScopeEntry[]> => list);
    return api;
  };

  it("the host's list for this org is used: no scopes read (app page)", async () => {
    const api = withScopes();
    render(
      <ScopedMembers
        api={api}
        place={{ kind: "app", org: "acme", app: "plantmanager" }}
        knownScopes={{ org: "acme", scopes: list }}
        knownMe={[orgOwner]}
        nowSeconds={() => NOW}
      />,
    );
    await screen.findByTestId("scope-members-via-org");
    expect(api.scopes).not.toHaveBeenCalled();
  });

  it("the host's list for this org is used: no scopes read (org page)", async () => {
    const api = withScopes();
    render(
      <ScopedMembers
        api={api}
        place={{ kind: "org", org: "acme" }}
        knownScopes={{ org: "acme", scopes: list }}
        knownMe={[orgOwner]}
        nowSeconds={() => NOW}
      />,
    );
    await waitFor(() => expect(api.members).toHaveBeenCalledWith(ORG));
    expect(api.scopes).not.toHaveBeenCalled();
  });

  it("a host list for another org is never used: this org is read once", async () => {
    const api = withScopes();
    render(
      <ScopedMembers
        api={api}
        place={{ kind: "org", org: "acme" }}
        knownScopes={{ org: "other", scopes: [] }}
        knownMe={[orgOwner]}
        nowSeconds={() => NOW}
      />,
    );
    await waitFor(() => expect(api.members).toHaveBeenCalledWith(ORG));
    expect(api.scopes).toHaveBeenCalledTimes(1);
    expect(api.scopes).toHaveBeenCalledWith("acme");
  });

  it("a host that passes no list: the screen reads it once", async () => {
    const api = withScopes();
    render(
      <ScopedMembers
        api={api}
        place={{ kind: "org", org: "acme" }}
        knownMe={[orgOwner]}
        nowSeconds={() => NOW}
      />,
    );
    await waitFor(() => expect(api.members).toHaveBeenCalledWith(ORG));
    expect(api.scopes).toHaveBeenCalledTimes(1);
  });

  it("a place the host's list does not have says so, with no read", async () => {
    const api = withScopes();
    render(
      <ScopedMembers
        api={api}
        place={{ kind: "app", org: "acme", app: "pharmaqr" }}
        knownScopes={{ org: "acme", scopes: list }}
        nowSeconds={() => NOW}
      />,
    );
    expect(
      (await screen.findByTestId("scope-members-error")).textContent,
    ).toContain("app pharmaqr in org acme");
    expect(api.scopes).not.toHaveBeenCalled();
  });
});
