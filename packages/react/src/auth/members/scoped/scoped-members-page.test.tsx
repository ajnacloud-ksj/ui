import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { type ScopeMembersApi, ScopeMembersError } from "./scope-api";
import type {
  Me,
  Membership,
  RoleDefinition,
  ScopeEntry,
} from "./scope-contract";
import { ScopedMembers } from "./scoped-members";

/** The approved v2 boards (canvas 1796924724-d5f6): MainV2, MembersFilteredV2,
 *  MembersAppPageV2, ActivityV2. One scope at a time until the org entry offers "people". */
const ORG = "org:acme";
const PM = "app:acme:plant_manager";
const NOW = 1_800_000_000;
const DAY = 86_400;
const iso = (s: number) => new Date(s * 1000).toISOString();

const SCOPES: ScopeEntry[] = [
  { scope: ORG, kind: "org", label: "Acme Nurseries" },
  { scope: PM, kind: "app", label: "Plant Manager", app_name: "plant-manager" },
];
const role = (
  scope: string,
  name: string,
  base: RoleDefinition["base"],
): RoleDefinition => ({
  scope,
  name,
  base,
  capabilities: [],
  version: 1,
  updated_by: "s-asha",
  updated_at: "2026-12-04T00:00:00Z",
});
const roles = (scope: string) => [
  role(scope, "viewer", "viewer"),
  role(scope, "member", "member"),
  role(scope, "admin", "admin"),
  role(scope, "owner", "owner"),
];
const person = (
  scope: string,
  sub: string,
  email: string,
  more: Partial<Membership> = {},
): Membership => ({
  scope,
  sub,
  email,
  role_name: "member",
  status: "active",
  granted_by: "s-asha",
  granted_at: iso(NOW - 12 * DAY),
  ...more,
});
const ORG_MEMBERS = [
  person(ORG, "s-asha", "asha@acme.example", {
    name: "Asha Verma",
    role_name: "owner",
  }),
  person(ORG, "s-ravi", "ravi@acme.example", { role_name: "admin" }),
  person(ORG, "s-sam", "sam@acme.example", {
    status: "invited",
    granted_by: "s-ravi",
    granted_at: iso(NOW - 3 * 3600),
    invite_expires_at: NOW + 6 * DAY + 3600,
  }),
];
const PM_MEMBERS = [
  person(PM, "s-asha", "asha@acme.example", {
    name: "Asha Verma",
    role_name: "admin",
    added: "org_owner",
  }),
  person(PM, "s-meera", "meera@acme.example", { granted_by: "s-ravi" }),
];
const ALL = [
  "members.read",
  "members.invite",
  "members.role.assign",
  "members.remove",
  "members.suspend",
  "audit.read",
];
const me = (scope: string): Me => ({
  scope,
  role_name: "owner",
  capabilities: ALL,
  step_up_until: NOW + 600,
});

function fakeApi(scopes: ScopeEntry[] = SCOPES): ScopeMembersApi {
  return {
    scopes: vi.fn(async () => scopes),
    me: vi.fn(async (scope: string) => me(scope)),
    members: vi.fn(async (scope: string) =>
      scope === PM ? PM_MEMBERS : ORG_MEMBERS,
    ),
    roles: vi.fn(async (scope: string) => roles(scope)),
    audit: vi.fn(async (scope: string) => ({
      entries: [
        {
          at: iso(NOW - 3600),
          actor: "s-ravi",
          action: "member.suspend",
          scope,
          target: "s-sam",
        },
      ],
    })),
    invite: vi.fn(),
    changeRole: vi.fn(),
    changeRoles: vi.fn(),
    setStatus: vi.fn(),
    remove: vi.fn(),
    accept: vi.fn(),
    roleVersions: vi.fn(),
    putRole: vi.fn(),
    capabilityMenu: vi.fn(),
  };
}

const nowSeconds = () => NOW;

async function showOrg(api = fakeApi()) {
  render(
    <ScopedMembers
      api={api}
      place={{ kind: "org", org: "acme" }}
      nowSeconds={nowSeconds}
    />,
  );
  await screen.findByRole("list", { name: "Members" });
  return api;
}

async function showApp(api = fakeApi()) {
  render(
    <ScopedMembers
      api={api}
      place={{ kind: "app", org: "acme", app: "plant-manager" }}
      breadcrumb={<a href="/apps">Apps</a>}
      media={<span>P</span>}
      nowSeconds={nowSeconds}
    />,
  );
  await screen.findByRole("list", { name: "Members" });
  return api;
}

const rowOf = (email: string) =>
  screen.getByText(email).closest("li") as HTMLElement;

describe("the Members page as the approved boards", () => {
  it("names the organisation's page and says what an org role does", async () => {
    await showOrg();
    expect(
      screen.getByRole("heading", {
        level: 1,
        name: "Members of Acme Nurseries",
      }),
    ).toBeTruthy();
    expect(
      screen.getByText(
        /A role in the organisation lets a member manage members/,
      ),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Invite a person" }),
    ).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Members 3" })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Activity" })).toBeTruthy();
  });

  it("names an app's page, with the host's breadcrumb and picture", async () => {
    await showApp();
    expect(
      screen.getByRole("heading", {
        level: 1,
        name: "Members of Plant Manager",
      }),
    ).toBeTruthy();
    expect(
      screen.getByText(
        "Their role in Plant Manager decides what they can see and do in it.",
      ),
    ).toBeTruthy();
    const crumbs = screen.getByRole("navigation", { name: "Breadcrumb" });
    expect(within(crumbs).getByRole("link", { name: "Apps" })).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Invite to Plant Manager" }),
    ).toBeTruthy();
  });

  it("shows each person with a name or email, the status note and who added them", async () => {
    await showOrg();
    const asha = rowOf("asha@acme.example");
    expect(within(asha).getByText("Asha Verma")).toBeTruthy();
    expect(within(asha).getByText("AV")).toBeTruthy();
    const sam = rowOf("sam@acme.example");
    expect(within(sam).getByText("Invitation ends in 6 days")).toBeTruthy();
    expect(within(sam).getByText("3 hours ago")).toBeTruthy();
    expect(within(sam).getByText("by ravi@acme.example")).toBeTruthy();
  });

  it('says "Added automatically (organisation owner)" only when the record says so', async () => {
    await showApp();
    expect(
      within(rowOf("asha@acme.example")).getByText(
        "Added automatically (organisation owner)",
      ),
    ).toBeTruthy();
    expect(
      within(rowOf("meera@acme.example")).queryByText(/Added automatically/),
    ).toBeNull();
  });

  it("keeps a person's actions in one menu, named for the person", async () => {
    await showApp();
    await userEvent.click(
      screen.getByRole("button", { name: "Actions for meera@acme.example" }),
    );
    expect(
      await screen.findByRole("menuitem", { name: "Suspend access" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("menuitem", { name: "Remove from Plant Manager" }),
    ).toBeTruthy();
    expect(screen.getByRole("menuitemradio", { name: "Admin" })).toBeTruthy();
  });

  it("finds people by name or email", async () => {
    await showOrg();
    await userEvent.type(
      screen.getByRole("searchbox", { name: "Search by name or email" }),
      "asha",
    );
    const list = screen.getByRole("list", { name: "Members" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(1);
    expect(screen.getByRole("tab", { name: "Members 1" })).toBeTruthy();
  });

  it("reads the activity only when its tab opens, once", async () => {
    const api = await showOrg();
    expect(api.audit).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("tab", { name: "Activity" }));
    expect(
      await screen.findByText(/cannot sign in to Acme Nurseries until resumed/),
    ).toBeTruthy();
    await userEvent.click(screen.getByRole("tab", { name: "Members 3" }));
    await userEvent.click(screen.getByRole("tab", { name: "Activity" }));
    expect(api.audit).toHaveBeenCalledTimes(1);
  });
});

describe("the App filter: one scope at a time (no org-wide read yet)", () => {
  it("offers the organisation and each app, and says the list is the organisation's own", async () => {
    await showOrg();
    const filter = screen.getByRole("combobox", { name: "App" });
    expect(
      within(filter)
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["Organisation only", "Plant Manager"]);
    expect(
      screen.getByText(
        "This list shows the organisation's own members. To see the members of an app, choose the app.",
      ),
    ).toBeTruthy();
  });

  it("an app chosen reads that app's list once and shows its role in that app", async () => {
    const api = await showOrg();
    await userEvent.selectOptions(
      screen.getByRole("combobox", { name: "App" }),
      "Plant Manager",
    );
    await screen.findByText("meera@acme.example");
    expect(
      screen.getByRole("heading", {
        level: 1,
        name: "Members of Acme Nurseries",
      }),
    ).toBeTruthy();
    expect(
      screen.getByText(
        "Showing the members of Plant Manager. Their role here is their role in Plant Manager.",
      ),
    ).toBeTruthy();
    expect(screen.getByText("Role in Plant Manager")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Invite to Plant Manager" }),
    ).toBeTruthy();
    await waitFor(() =>
      expect(
        vi.mocked(api.members).mock.calls.filter(([s]) => s === PM),
      ).toHaveLength(1),
    );
  });

  it("never calls per app on its own: only the chosen scope is read", async () => {
    const api = await showOrg();
    expect(vi.mocked(api.members).mock.calls.map(([s]) => s)).toEqual([ORG]);
  });
});

describe("the phone's filter sheet (the MembersPhoneV2 board)", () => {
  it("opens the filters in a sheet: the App as choices, the role and the status", async () => {
    const api = await showOrg();
    await userEvent.click(screen.getByRole("button", { name: "Filters" }));
    const sheet = await screen.findByRole("dialog", { name: "Filters" });
    expect(
      within(sheet)
        .getAllByRole("radio")
        .map(
          (r) =>
            r.getAttribute("aria-label") ?? r.closest("label")?.textContent,
        ),
    ).toEqual(["Organisation only", "Plant Manager"]);
    await userEvent.click(
      within(sheet).getByRole("radio", { name: "Plant Manager" }),
    );
    await screen.findByText("meera@acme.example");
    expect(screen.getByRole("button", { name: "Filters 1" })).toBeTruthy();
    expect(vi.mocked(api.members).mock.calls.map(([s]) => s)).toEqual([
      ORG,
      PM,
    ]);
  });

  it("counts the chosen filters on the button and shows the matches", async () => {
    await showOrg();
    await userEvent.click(screen.getByRole("button", { name: "Filters" }));
    const sheet = await screen.findByRole("dialog", { name: "Filters" });
    await userEvent.selectOptions(
      within(sheet).getByRole("combobox", { name: "Status" }),
      "invited",
    );
    await userEvent.click(
      within(sheet).getByRole("button", { name: "Show 1 member" }),
    );
    expect(screen.getByRole("button", { name: "Filters 1" })).toBeTruthy();
    expect(
      within(screen.getByRole("list", { name: "Members" })).getAllByRole(
        "listitem",
      ),
    ).toHaveLength(1);
  });
});

describe("PR 5: older activity, names, and (you)", () => {
  it("shows older activity from the audit's next cursor, and adds it below", async () => {
    const api = fakeApi();
    vi.mocked(api.audit).mockImplementation(async (scope, cursor) =>
      cursor === "c2"
        ? {
            entries: [
              {
                at: iso(NOW - 40 * DAY),
                actor: "s-asha",
                action: "member.remove",
                scope,
                target: "s-old",
                target_email: "old@acme.example",
              },
            ],
          }
        : {
            entries: [
              {
                at: iso(NOW - 3600),
                actor: "s-ravi",
                action: "member.resume",
                scope,
                target: "s-sam",
              },
            ],
            next: "c2",
          },
    );
    await showOrg(api);
    await userEvent.click(screen.getByRole("tab", { name: "Activity" }));
    await userEvent.click(
      await screen.findByRole("button", { name: "Show older activity" }),
    );
    expect(await screen.findByText(/removed/)).toBeTruthy();
    expect(screen.getByText(/resumed/)).toBeTruthy();
    expect(vi.mocked(api.audit).mock.calls.map(([, c]) => c)).toEqual([
      undefined,
      "c2",
    ]);
    expect(
      screen.queryByRole("button", { name: "Show older activity" }),
    ).toBeNull();
  });

  it("says when older activity could not load, and tries again on request", async () => {
    const api = fakeApi();
    let fail = true;
    vi.mocked(api.audit).mockImplementation(async (scope, cursor) => {
      if (cursor === "c2" && fail) {
        fail = false;
        throw new Error("timeout");
      }
      return cursor === "c2"
        ? { entries: [] }
        : {
            entries: [
              {
                at: iso(NOW - 60),
                actor: "s-ravi",
                action: "member.resume",
                scope,
                target: "s-sam",
              },
            ],
            next: "c2",
          };
    });
    await showOrg(api);
    await userEvent.click(screen.getByRole("tab", { name: "Activity" }));
    await userEvent.click(
      await screen.findByRole("button", { name: "Show older activity" }),
    );
    expect(
      await screen.findByText("Older activity could not load."),
    ).toBeTruthy();
    await userEvent.click(
      screen.getByRole("button", { name: "Show older activity" }),
    );
    await waitFor(() =>
      expect(screen.queryByText("Older activity could not load.")).toBeNull(),
    );
  });

  it("names the actor by the entry's name when the list does not have them", async () => {
    const api = fakeApi();
    vi.mocked(api.audit).mockImplementation(async (scope) => ({
      entries: [
        {
          at: iso(NOW - 60),
          actor: "s-olga",
          actor_name: "Olga Nair",
          actor_email: "olga@acme.example",
          action: "member.resume",
          scope,
          target: "s-asha",
        },
      ],
    }));
    await showOrg(api);
    await userEvent.click(screen.getByRole("tab", { name: "Activity" }));
    const sentence = await screen.findByText(/resumed/);
    expect(sentence.textContent).toBe("Olga Nair resumed Asha Verma.");
  });

  it("marks the caller's own row \"(you)\" when /me gives the caller's id", async () => {
    const api = fakeApi();
    vi.mocked(api.me).mockImplementation(async (scope: string) => ({
      ...me(scope),
      sub: "s-asha",
    }));
    await showOrg(api);
    expect(within(rowOf("asha@acme.example")).getByText("(you)")).toBeTruthy();
    expect(within(rowOf("ravi@acme.example")).queryByText("(you)")).toBeNull();
  });
});

describe("ScopedMembers passes onSignInAgain to the screen", () => {
  it("the button of a change refused for an old sign-in calls the host", async () => {
    const onSignInAgain = vi.fn();
    const api = fakeApi();
    vi.mocked(api.remove).mockRejectedValue(
      new ScopeMembersError("reauth", 403),
    );
    render(
      <ScopedMembers
        api={api}
        place={{ kind: "org", org: "acme" }}
        nowSeconds={nowSeconds}
        onSignInAgain={onSignInAgain}
      />,
    );
    await screen.findByText("ravi@acme.example");
    await userEvent.click(
      screen.getByRole("button", { name: "Actions for ravi@acme.example" }),
    );
    await userEvent.click(await screen.findByText(/^Remove from/));
    await userEvent.click(
      await screen.findByTestId("scope-members-confirm-ok"),
    );
    const notice = await screen.findByTestId("scope-members-notice");
    await userEvent.click(
      within(notice).getByRole("button", { name: "Sign in again" }),
    );
    expect(onSignInAgain).toHaveBeenCalledTimes(1);
  });
});
