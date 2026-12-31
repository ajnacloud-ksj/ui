/**
 * Record 2, diag pass 3 (A.4): a person whose own record here is ACTIVE but who may not read
 * the member list (an app member, a viewer) landed on the page their invitation mail links to
 * and read only "You do not have the permission to see the members here." The page now says
 * what is true: they are a member, with their role, and the way to open the app.
 */
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { type ScopeMembersApi, ScopeMembersError } from "./scope-api";
import type { Me } from "./scope-contract";
import { ScopeMembersScreen } from "./scope-members-screen";

const APP = "app:acme:plantmanager";
const NOW = 1_800_000_000;
const member: Me = {
  scope: APP,
  role_name: "member",
  capabilities: [],
  step_up_until: NOW + 600,
};

function api(me: Me) {
  return {
    scopes: vi.fn(),
    me: vi.fn(async () => me),
    members: vi.fn(),
    roles: vi.fn(),
    audit: vi.fn(),
    invite: vi.fn(),
    changeRole: vi.fn(),
    changeRoles: vi.fn(),
    setStatus: vi.fn(),
    remove: vi.fn(),
    roleVersions: vi.fn(),
    putRole: vi.fn(),
    capabilityMenu: vi.fn(),
    accept: vi.fn(),
  } as unknown as ScopeMembersApi & { members: ReturnType<typeof vi.fn> };
}

async function show(a: ScopeMembersApi, openHref?: string) {
  render(
    <ScopeMembersScreen
      api={a}
      scope={APP}
      label="Plant Manager"
      openHref={openHref}
      nowSeconds={() => NOW}
    />,
  );
  await waitFor(() =>
    expect(screen.queryByText("Loading members…")).toBeNull(),
  );
}

describe("an active member who may not read the member list", () => {
  it("is told they are a member, with their role, and how to open the app", async () => {
    const a = api(member);
    await show(a);
    const state = screen.getByTestId("scope-members-member");
    expect(state.textContent).toContain("You are a member of Plant Manager.");
    expect(state.textContent).toContain("Your role here is member.");
    const open = screen.getByTestId("scope-members-open");
    expect(open.textContent).toBe("Open Plant Manager");
    expect(open.getAttribute("href")).toBe("/");
    expect(a.members).not.toHaveBeenCalled();
  });

  it("is never told only that they lack a permission", async () => {
    await show(api(member));
    expect(screen.queryByTestId("scope-members-no-permission")).toBeNull();
    expect(
      screen.queryByText(
        "You do not have the permission to see the members here.",
      ),
    ).toBeNull();
  });

  it("is not offered Accept (there is nothing to accept)", async () => {
    await show(api(member));
    expect(screen.queryByTestId("scope-members-accept")).toBeNull();
    expect(screen.queryByTestId("scope-members-accept-hint")).toBeNull();
  });

  it("the host names where the app opens", async () => {
    await show(api(member), "/apps");
    expect(screen.getByTestId("scope-members-open").getAttribute("href")).toBe(
      "/apps",
    );
  });
});

describe("the app-only colleague's own accept (diag pass 3: the accepted text was lost)", () => {
  it('after the accept the page keeps "You are now a member" and its Open link', async () => {
    let active = false;
    const a = api(member);
    a.me = vi.fn(async (scope: string) => {
      if (scope === APP && active) return member;
      throw new ScopeMembersError("not_member", 404);
    }) as unknown as ScopeMembersApi["me"];
    a.accept = vi.fn(async () => {
      active = true;
      return {
        scope: APP,
        sub: "me",
        email: "me@x.test",
        role_name: "member",
        status: "active",
        granted_by: "o",
        granted_at: "2026-12-09T00:00:00Z",
      };
    }) as unknown as ScopeMembersApi["accept"];
    render(
      <ScopeMembersScreen
        api={a}
        scope={APP}
        label="Plant Manager"
        orgScope="org:acme"
        knownMe={[
          {
            scope: "org:acme",
            refused: new ScopeMembersError("not_member", 404),
          },
        ]}
        nowSeconds={() => NOW}
      />,
    );
    await userEvent.click(await screen.findByTestId("scope-members-accept"));
    const done = await screen.findByTestId("scope-members-accepted");
    await waitFor(() => expect(a.me).toHaveBeenCalledTimes(2));
    expect(screen.getByTestId("scope-members-accepted")).toBe(done);
    expect(done.textContent).toContain(
      "You are now a member of Plant Manager.",
    );
    expect(
      screen.getByRole("link", { name: "Open Plant Manager" }),
    ).toBeTruthy();
    expect(
      screen.queryByText(
        "You do not have the permission to see the members here.",
      ),
    ).toBeNull();
  });
});
