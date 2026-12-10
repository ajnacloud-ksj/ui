/**
 * The mount reads start together when nothing needs another's answer (green-box-e5, step 9:
 * an app's Members page took 8–12 s with each read 1.2–2.2 s warm, one after another).
 * The rule stays: a caller who may not read the list never causes a list read. The list
 * starts at mount only when the screen already knows the caller may read it: the host's
 * answer for this scope, or the host's org answer (an org admin reads every app's list
 * through the org).
 */
import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { type ScopeMembersApi, ScopeMembersError } from "./scope-api";
import type {
  KnownAnswer,
  Me,
  Membership,
  RoleDefinition,
} from "./scope-contract";
import { ScopeMembersScreen } from "./scope-members-screen";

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
const me = (scope: string, capabilities: string[], role = "admin"): Me => ({
  scope,
  role_name: role,
  capabilities,
  step_up_until: NOW + 600,
});
const ana: Membership = {
  scope: APP,
  sub: "ana",
  email: "ana@example.test",
  role_name: "member",
  status: "active",
  granted_by: "sub-a",
  granted_at: "2026-12-09T00:00:00Z",
};

/** A read that resolves (or fails) only when the test says so. */
function held<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((ok, no) => {
    resolve = ok;
    reject = no;
  });
  return { promise, resolve, reject };
}

function heldApi() {
  const reads = {
    me: new Map<string, ReturnType<typeof held<Me>>>(),
    members: held<Membership[]>(),
    roles: held<RoleDefinition[]>(),
  };
  const api = {
    scopes: vi.fn(),
    me: vi.fn((scope: string) => {
      const r = held<Me>();
      reads.me.set(scope, r);
      return r.promise;
    }),
    members: vi.fn(() => reads.members.promise),
    roles: vi.fn(() => reads.roles.promise),
    audit: vi.fn(async () => ({ entries: [], next: null })),
    invite: vi.fn(),
    accept: vi.fn(),
    changeRole: vi.fn(),
    suspend: vi.fn(),
    resume: vi.fn(),
    remove: vi.fn(),
    defineRole: vi.fn(),
  };
  return { api: api as unknown as ScopeMembersApi & typeof api, reads };
}

function mount(
  api: ScopeMembersApi,
  scope: string,
  known: KnownAnswer[] | undefined,
) {
  render(
    <ScopeMembersScreen
      api={api}
      scope={scope}
      label={scope === ORG ? "Acme" : "Plant Manager"}
      orgScope={scope === ORG ? undefined : ORG}
      knownMe={known}
      nowSeconds={() => NOW}
    />,
  );
}

/** Lets every started promise chain run, with no read resolved. */
const settle = () => new Promise((r) => setTimeout(r, 0));

describe("the mount reads start together", () => {
  it("app page, the host's org answer can read: app /me, members and roles are all in flight at once", async () => {
    const { api, reads } = heldApi();
    mount(api, APP, [me(ORG, MANAGE, "owner")]);
    await settle();
    // Nothing has resolved, and all three reads are in flight.
    expect(api.me.mock.calls.map(([s]) => s)).toEqual([APP]);
    expect(api.members).toHaveBeenCalledTimes(1);
    expect(api.roles).toHaveBeenCalledTimes(1);

    reads.members.resolve([ana]);
    reads.roles.resolve(roles);
    reads.me.get(APP)!.resolve(me(APP, MANAGE));
    expect(await screen.findByText("ana@example.test")).toBeTruthy();
    // The count per load does not grow.
    expect(api.me).toHaveBeenCalledTimes(1);
    expect(api.members).toHaveBeenCalledTimes(1);
    expect(api.roles).toHaveBeenCalledTimes(1);
  });

  it("an org admin who is not in the app: the early lists are used through the org, never read again", async () => {
    const { api, reads } = heldApi();
    mount(api, APP, [me(ORG, MANAGE, "owner")]);
    await settle();
    reads.me.get(APP)!.reject(new ScopeMembersError("not_member", 404));
    reads.members.resolve([ana]);
    reads.roles.resolve(roles);
    expect(await screen.findByText("ana@example.test")).toBeTruthy();
    expect(api.members).toHaveBeenCalledTimes(1);
    expect(api.roles).toHaveBeenCalledTimes(1);
    expect(api.me.mock.calls.map(([s]) => s)).toEqual([APP]);
  });

  it("the org's own page with the host's answer: members and roles start at mount, no /me read", async () => {
    const { api } = heldApi();
    mount(api, ORG, [me(ORG, MANAGE, "owner")]);
    await settle();
    expect(api.me).not.toHaveBeenCalled();
    expect(api.members).toHaveBeenCalledTimes(1);
    expect(api.roles).toHaveBeenCalledTimes(1);
  });

  it("a host org answer that cannot read: the order stays (app /me first), and no list read before it", async () => {
    const { api, reads } = heldApi();
    mount(api, APP, [me(ORG, [], "member")]);
    await settle();
    expect(api.me.mock.calls.map(([s]) => s)).toEqual([APP]);
    expect(api.members).not.toHaveBeenCalled();
    expect(api.roles).not.toHaveBeenCalled();

    reads.me.get(APP)!.resolve(me(APP, MANAGE));
    await waitFor(() => expect(api.members).toHaveBeenCalledTimes(1));
    expect(api.roles).toHaveBeenCalledTimes(1);
  });

  it("no host answer: the order stays, and a caller without members.read never causes a list read", async () => {
    const { api, reads } = heldApi();
    mount(api, APP, undefined);
    await settle();
    expect(api.members).not.toHaveBeenCalled();
    reads.me.get(APP)!.resolve(me(APP, [], "viewer"));
    await settle();
    await settle();
    expect(api.members).not.toHaveBeenCalled();
    expect(api.roles).not.toHaveBeenCalled();
  });

  it("an org admin who is a VIEWER in the app: the early lists are not shown (the app's answer decides)", async () => {
    const { api, reads } = heldApi();
    mount(api, APP, [me(ORG, MANAGE, "owner")]);
    await settle();
    reads.me.get(APP)!.resolve(me(APP, [], "viewer"));
    reads.members.resolve([ana]);
    reads.roles.resolve(roles);
    await waitFor(() =>
      expect(screen.queryByText("Loading members…")).toBeNull(),
    );
    expect(screen.queryByText("ana@example.test")).toBeNull();
  });

  it("a failed early list read is the screen's error only when the caller may read the list", async () => {
    const { api, reads } = heldApi();
    mount(api, APP, [me(ORG, MANAGE, "owner")]);
    await settle();
    reads.members.reject(new ScopeMembersError("network", 0));
    reads.roles.resolve(roles);
    reads.me.get(APP)!.resolve(me(APP, MANAGE));
    await waitFor(() =>
      expect(screen.queryByText("Loading members…")).toBeNull(),
    );
    expect(screen.queryByText("ana@example.test")).toBeNull();
    expect(api.members).toHaveBeenCalledTimes(1);
  });
});
