/**
 * ui #68: an org OWNER or ADMIN manages an app's members through the org (the cockpit's
 * gates.require_member_admin accepts the org grant's capability in an app scope). The app's
 * GET /me stays 404 not_member for them; the screen decides from the ORG scope's /me.
 * Org owner → the app owner's ceiling, org admin → the app admin's: the roles offered come from
 * the app's own roles answer and the actor's role there, never computed from the org.
 * And a person with an open invitation accepts it here (POST /v1/scopes/<app>/invites/accept).
 */
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { type ScopeMembersApi, ScopeMembersError } from "./scope-api";
import type { Me, Membership, RoleDefinition } from "./scope-contract";
import { ScopeMembersScreen } from "./scope-members-screen";

const APP = "app:acme:plantmanager";
const ORG = "org:acme";
const NOW = 1_800_000_000;
const role = (name: string, base: RoleDefinition["base"]): RoleDefinition => ({
  scope: APP,
  name,
  base,
  capabilities: [],
  version: 1,
  updated_by: "sub-a",
  updated_at: "2026-12-09T00:00:00Z",
});
const APP_ROLES = [
  role("viewer", "viewer"),
  role("member", "member"),
  role("admin", "admin"),
  role("owner", "owner"),
];
const MANAGE = [
  "members.read",
  "members.invite",
  "members.role.assign",
  "members.remove",
  "members.suspend",
];
const orgMe = (role_name: string, capabilities: string[]): Me => ({
  scope: ORG,
  role_name,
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

function fakeApi(
  org: Me | Error,
  accept: () => Promise<Membership> = async () => ({ ...ana, sub: "me" }),
): ScopeMembersApi & { accept: ReturnType<typeof vi.fn> } {
  return {
    scopes: vi.fn(),
    me: vi.fn(async (scope: string) => {
      if (scope === APP) throw new ScopeMembersError("not_member", 404);
      if (org instanceof Error) throw org;
      return org;
    }),
    members: vi.fn(async () => [ana]),
    roles: vi.fn(async () => APP_ROLES),
    audit: vi.fn(),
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
    accept: vi.fn(accept),
  };
}

async function show(api: ScopeMembersApi, orgScope: string | null = ORG) {
  render(
    <ScopeMembersScreen
      api={api}
      scope={APP}
      label="Plant Manager"
      orgScope={orgScope ?? undefined}
      nowSeconds={() => NOW}
    />,
  );
  await waitFor(() =>
    expect(screen.queryByText("Loading members…")).toBeNull(),
  );
}
const byId = (id: string) => screen.queryByTestId(id);
const options = (id: string) =>
  Array.from((screen.getByTestId(id) as HTMLSelectElement).options)
    .map((o) => o.value)
    .filter(Boolean);

describe("an org manager on an app's Members page (no app role)", () => {
  it("an org OWNER sees the app's members and may invite up to the app owner", async () => {
    const api = fakeApi(orgMe("owner", MANAGE));
    await show(api);
    expect(byId("scope-members-not-member")).toBeNull();
    expect(screen.getByText("ana@example.test")).toBeTruthy();
    expect(api.me).toHaveBeenCalledWith(ORG);
    expect(byId("scope-members-via-org")?.textContent).toContain(
      "through the organisation",
    );
    await userEvent.click(screen.getByTestId("scope-members-invite"));
    expect(options("scope-invite-role")).toEqual([
      "viewer",
      "member",
      "admin",
      "owner",
    ]);
  });

  it("an org ADMIN may invite up to the app admin, never owner", async () => {
    await show(fakeApi(orgMe("admin", MANAGE)));
    await userEvent.click(screen.getByTestId("scope-members-invite"));
    expect(options("scope-invite-role")).toEqual(["viewer", "member", "admin"]);
  });

  it("a plain org member still sees only 'not a member', and the list is never read", async () => {
    const api = fakeApi(orgMe("member", []));
    await show(api);
    expect(byId("scope-members-not-member")?.textContent).toContain(
      "You are not a member of Plant Manager.",
    );
    expect(api.members).not.toHaveBeenCalled();
  });

  it("without an org scope (a platform page) nothing is read through the org", async () => {
    const api = fakeApi(orgMe("owner", MANAGE));
    await show(api, null);
    expect(byId("scope-members-not-member")).toBeTruthy();
    expect(api.me).not.toHaveBeenCalledWith(ORG);
  });

  it("an org /me that is refused is the screen's not-member state, not an error", async () => {
    await show(fakeApi(new ScopeMembersError("not_member", 404)));
    expect(byId("scope-members-not-member")).toBeTruthy();
  });

  it("the org's sign-in window decides the step-up (an old sign-in disables the changes)", async () => {
    await show(fakeApi({ ...orgMe("owner", MANAGE), step_up_until: NOW - 1 }));
    expect(
      (screen.getByTestId("scope-members-invite") as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });
});

describe("accept the invitation (POST /v1/scopes/<scope>/invites/accept)", () => {
  it("is offered to an org manager who is not yet an app member, and reloads after it", async () => {
    const api = fakeApi(orgMe("owner", MANAGE));
    await show(api);
    await userEvent.click(screen.getByTestId("scope-members-accept"));
    await waitFor(() => expect(api.accept).toHaveBeenCalledWith(APP));
    await waitFor(() => expect(api.me).toHaveBeenCalledTimes(4));
  });

  it("is offered on the not-member state too", async () => {
    const api = fakeApi(orgMe("member", []));
    await show(api);
    await userEvent.click(screen.getByTestId("scope-members-accept"));
    await waitFor(() => expect(api.accept).toHaveBeenCalledWith(APP));
  });

  it.each([
    ["not_member", 404, "You have no open invitation here."],
    [
      "invite_expired",
      410,
      "This invitation has ended. Ask an admin to invite you again.",
    ],
    ["already_member", 409, "You are already a member here."],
  ])("names the server's %s answer", async (code, status, text) => {
    const api = fakeApi(orgMe("member", []), async () => {
      throw new ScopeMembersError(code as "not_member", status);
    });
    await show(api);
    await userEvent.click(screen.getByTestId("scope-members-accept"));
    expect(await screen.findByText(text)).toBeTruthy();
  });

  it("is not offered to an app member", async () => {
    const api = fakeApi(orgMe("owner", MANAGE));
    api.me = vi.fn(async (): Promise<Me> => ({
      scope: APP,
      role_name: "admin",
      capabilities: MANAGE,
      step_up_until: NOW + 600,
    }));
    await show(api);
    expect(byId("scope-members-accept")).toBeNull();
    expect(byId("scope-members-via-org")).toBeNull();
  });
});

describe("the invited colleague's first screen (no org capability at all)", () => {
  const plain = () => fakeApi(orgMe("member", []));

  it("offers Accept to a plain invited member, never the list", async () => {
    const api = plain();
    await show(api);
    expect(byId("scope-members-accept")).toBeTruthy();
    // The new-account mail cannot say it (its text is fixed in the SDK): the page says it.
    expect(byId("scope-members-accept-hint")?.textContent).toBe(
      "If you have been invited to Plant Manager, press Accept the invitation to start.",
    );
    expect(api.members).not.toHaveBeenCalled();
  });

  it("after a successful accept it says so and links to open the app from the portal home", async () => {
    const api = plain();
    await show(api);
    await userEvent.click(screen.getByTestId("scope-members-accept"));
    const done = await screen.findByTestId("scope-members-accepted");
    expect(done.textContent).toContain(
      "You are now a member of Plant Manager.",
    );
    const open = screen.getByRole("link", { name: "Open Plant Manager" });
    expect(open.getAttribute("href")).toBe("/");
  });

  it("the host may name where the app opens", async () => {
    const api = plain();
    render(
      <ScopeMembersScreen
        api={api}
        scope={APP}
        label="Plant Manager"
        orgScope={ORG}
        openHref="/apps"
        nowSeconds={() => NOW}
      />,
    );
    await userEvent.click(await screen.findByTestId("scope-members-accept"));
    const open = await screen.findByRole("link", {
      name: "Open Plant Manager",
    });
    expect(open.getAttribute("href")).toBe("/apps");
  });
});

describe("a change that needs a fresh sign-in (403 reauth), managed through the org", () => {
  it("says to sign in again, as the org Members page does", async () => {
    const api = fakeApi(orgMe("owner", MANAGE));
    api.invite = vi.fn(async () => {
      throw new ScopeMembersError("reauth", 403);
    });
    await show(api);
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
    await userEvent.click(
      await screen.findByTestId("scope-members-confirm-ok"),
    );
    expect(
      (await screen.findByTestId("scope-members-notice")).textContent,
    ).toContain("Sign in again to change members");
  });
});
