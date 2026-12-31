import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { type ScopeMembersApi, ScopeMembersError } from "./scope-api";
import type { Me, Membership, RoleDefinition } from "./scope-contract";
import { ScopeMembersScreen, STEP_UP_TICK_MS } from "./scope-members-screen";

const SCOPE = "org:acme";
const NOW = 1_800_000_000;
const role = (name: string, base: RoleDefinition["base"]): RoleDefinition => ({
  scope: SCOPE,
  name,
  base,
  capabilities: [],
  version: 1,
  updated_by: "sub-a",
  updated_at: "2026-12-04T00:00:00Z",
});
const ROLES = [
  role("viewer", "viewer"),
  role("member", "member"),
  role("admin", "admin"),
  role("owner", "owner"),
];
const member = (
  sub: string,
  role_name: string,
  status: Membership["status"] = "active",
): Membership => ({
  scope: SCOPE,
  sub,
  email: `${sub}@example.test`,
  role_name,
  status,
  granted_by: "sub-a",
  granted_at: "2026-12-04T00:00:00Z",
});
const ALL = [
  "members.read",
  "members.invite",
  "members.role.assign",
  "members.remove",
  "members.suspend",
  "audit.read",
];
const ADMIN: Me = {
  scope: SCOPE,
  role_name: "admin",
  capabilities: ALL,
  step_up_until: NOW + 600,
};

function fakeApi(
  me: Me | Error,
  members: Membership[] = [member("ana", "member")],
): ScopeMembersApi {
  return {
    scopes: vi.fn(),
    me: vi.fn(async () => {
      if (me instanceof Error) throw me;
      return me;
    }),
    members: vi.fn(async () => members),
    roles: vi.fn(async () => ROLES),
    audit: vi.fn(async () => ({
      entries: [
        {
          at: "2026-12-04T01:00:00Z",
          actor: "sub-a",
          action: "member.role.change",
          scope: SCOPE,
          target: "ana",
        },
      ],
    })),
    invite: vi.fn(async () => member("new", "viewer", "invited")),
    changeRole: vi.fn(async () => member("ana", "admin")),
    changeRoles: vi.fn(),
    setStatus: vi.fn(async () => member("ana", "member", "suspended")),
    remove: vi.fn(async () => undefined),
    accept: vi.fn(),
    roleVersions: vi.fn(),
    putRole: vi.fn(),
    capabilityMenu: vi.fn(),
  };
}

let clock = NOW;
const nowSeconds = () => clock;
afterEach(() => {
  clock = NOW;
  vi.useRealTimers();
});

async function show(api: ScopeMembersApi, scope = SCOPE) {
  render(
    <ScopeMembersScreen
      api={api}
      scope={scope}
      label="Acme"
      nowSeconds={nowSeconds}
    />,
  );
  await waitFor(() =>
    expect(screen.queryByText("Loading members…")).toBeNull(),
  );
}
const byId = (id: string) => screen.queryByTestId(id);
const button = (id: string) => screen.getByTestId(id) as HTMLButtonElement;
const options = (id: string) =>
  Array.from((screen.getByTestId(id) as HTMLSelectElement).options)
    .map((o) => o.value)
    .filter(Boolean);
/** A person's actions are in one menu: open it. */
async function openMenu(sub: string) {
  await userEvent.click(button(`scope-member-${sub}-actions`));
}
/** A menu item is off by aria-disabled; a button by its disabled property. */
const off = (id: string) => {
  const el = screen.getByTestId(id);
  return (
    (el as HTMLButtonElement).disabled === true ||
    el.getAttribute("aria-disabled") === "true" ||
    el.hasAttribute("data-disabled")
  );
};
/** The audit is in the Activity tab, read when the tab opens. */
async function openActivity() {
  await userEvent.click(screen.getByRole("tab", { name: "Activity" }));
}
async function confirm() {
  await userEvent.click(await screen.findByTestId("scope-members-confirm-ok"));
}

describe("a failed audit read stays in its own panel", () => {
  it("shows the members and roles when only the audit read fails, with a named notice and Try again in the audit panel", async () => {
    const api = fakeApi(ADMIN);
    vi.mocked(api.audit).mockRejectedValueOnce(
      new ScopeMembersError("unexpected", 503),
    );
    await show(api);
    expect(byId("scope-members-error")).toBeNull();
    expect(screen.getByText("ana@example.test")).toBeTruthy();
    await openActivity();
    await waitFor(() =>
      expect(byId("scope-members-audit")?.textContent).toContain(
        "The activity could not load.",
      ),
    );
    expect(byId("scope-members-audit-retry")).not.toBeNull();
  });

  it("Try again reads the audit trail once more and shows it", async () => {
    const api = fakeApi(ADMIN);
    vi.mocked(api.audit).mockRejectedValueOnce(new Error("timeout"));
    await show(api);
    await openActivity();
    await screen.findByTestId("scope-members-audit-retry");
    expect(api.audit).toHaveBeenCalledTimes(1);
    await userEvent.click(button("scope-members-audit-retry"));
    await waitFor(() =>
      expect(byId("scope-members-audit")?.textContent).toContain(
        "member.role.change",
      ),
    );
    expect(api.audit).toHaveBeenCalledTimes(2);
    expect(api.members).toHaveBeenCalledTimes(1);
    expect(byId("scope-members-audit-retry")).toBeNull();
  });

  it("shows the members and roles while the audit read is still running, with the panel's own loading state", async () => {
    const api = fakeApi(ADMIN);
    vi.mocked(api.audit).mockReturnValue(new Promise(() => {}));
    await show(api);
    expect(api.audit).not.toHaveBeenCalled();
    expect(screen.getByText("ana@example.test")).toBeTruthy();
    await openActivity();
    expect(byId("scope-members-error")).toBeNull();
    expect(byId("scope-members-audit")?.textContent).toContain(
      "Loading the activity",
    );
  });

  it("fills the audit panel in after the members list is shown", async () => {
    const api = fakeApi(ADMIN);
    let finish: (
      page: Awaited<ReturnType<ScopeMembersApi["audit"]>>,
    ) => void = () => {};
    vi.mocked(api.audit).mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    await show(api);
    expect(screen.getByText("ana@example.test")).toBeTruthy();
    await openActivity();
    finish({
      entries: [
        {
          at: "2026-12-04T02:00:00Z",
          actor: "sub-a",
          action: "member.invite",
          scope: SCOPE,
          target: "bo",
        },
      ],
    });
    await waitFor(() =>
      expect(byId("scope-members-audit")?.textContent).toContain(
        "A person who is not a member now invited a person who is not a member now.",
      ),
    );
  });

  it("never retries the audit read by itself", async () => {
    const api = fakeApi(ADMIN);
    vi.mocked(api.audit).mockRejectedValue(new Error("timeout"));
    await show(api);
    await openActivity();
    await new Promise((r) => setTimeout(r, 50));
    expect(api.audit).toHaveBeenCalledTimes(1);
  });

  it("a failed members read still fails the screen", async () => {
    const api = fakeApi(ADMIN);
    vi.mocked(api.members).mockRejectedValueOnce(
      new ScopeMembersError("unexpected", 503),
    );
    await show(api);
    expect(byId("scope-members-error")).not.toBeNull();
  });
});

describe("what can() shows", () => {
  it("lists the members and the audit trail for a person with the capabilities", async () => {
    await show(fakeApi(ADMIN));
    expect(screen.getByText("ana@example.test")).toBeTruthy();
    await openActivity();
    await waitFor(() =>
      expect(byId("scope-members-audit")?.textContent).toContain(
        "member.role.change",
      ),
    );
  });

  it("an active record without members.read is the member state, and never asks for the list", async () => {
    const api = fakeApi({ ...ADMIN, capabilities: [] });
    await show(api);
    expect(byId("scope-members-member")).not.toBeNull();
    expect(api.members).not.toHaveBeenCalled();
  });

  it("hides each action whose capability is missing", async () => {
    const api = fakeApi({ ...ADMIN, capabilities: ["members.read"] });
    await show(api);
    for (const id of [
      "scope-members-invite",
      "scope-member-ana-actions",
      "scope-members-audit",
    ])
      expect(byId(id), id).toBeNull();
    expect(screen.queryByRole("tab", { name: "Activity" })).toBeNull();
    expect(api.audit).not.toHaveBeenCalled();
  });
});

describe("invite", () => {
  it("preselects the least role, offers nothing above the actor's own, and preselects 7 days", async () => {
    await show(fakeApi(ADMIN));
    await userEvent.click(button("scope-members-invite"));
    expect(
      (screen.getByTestId("scope-invite-role") as HTMLSelectElement).value,
    ).toBe("viewer");
    expect(options("scope-invite-role")).toEqual(["viewer", "member", "admin"]);
    expect(
      (screen.getByTestId("scope-invite-days") as HTMLSelectElement).value,
    ).toBe("7");
    expect(options("scope-invite-days")).toEqual(
      Array.from({ length: 14 }, (_, i) => String(i + 1)),
    );
    expect(
      screen.queryByRole("option", { name: "Choose the days" }),
    ).toBeNull();
    expect(button("scope-invite-submit").disabled).toBe(true);
  });

  const APP_SCOPE = "app:acme:plantmanager";
  for (const [where, scope] of [
    ["org Members", SCOPE],
    ["app Members", APP_SCOPE],
  ] as const) {
    it(`${where}: the default invite sends expires_in_days 7, and Invite is on once email and role are set`, async () => {
      const api = fakeApi({ ...ADMIN, scope });
      await show(api, scope);
      await userEvent.click(button("scope-members-invite"));
      await userEvent.type(
        screen.getByTestId("scope-invite-email"),
        "new@example.test",
      );
      expect(button("scope-invite-submit").disabled).toBe(false);
      await userEvent.click(button("scope-invite-submit"));
      await confirm();
      expect(api.invite).toHaveBeenCalledWith(scope, {
        email: "new@example.test",
        role_name: "viewer",
        expires_in_days: 7,
      });
    });
  }

  it("confirms, then invites with the chosen role and expiry", async () => {
    const api = fakeApi(ADMIN);
    await show(api);
    await userEvent.click(button("scope-members-invite"));
    await userEvent.type(
      screen.getByTestId("scope-invite-email"),
      "new@example.test",
    );
    await userEvent.selectOptions(screen.getByTestId("scope-invite-days"), "3");
    await userEvent.click(button("scope-invite-submit"));
    expect(api.invite).not.toHaveBeenCalled();
    await confirm();
    expect(api.invite).toHaveBeenCalledWith(SCOPE, {
      email: "new@example.test",
      role_name: "viewer",
      expires_in_days: 3,
    });
  });
});

describe("a member's role, status and removal", () => {
  it("offers only roles up to the actor's own and confirms the change", async () => {
    const api = fakeApi(ADMIN);
    await show(api);
    await openMenu("ana");
    expect(
      (await screen.findAllByRole("menuitemradio")).map((r) => r.textContent),
    ).toEqual(["Viewer", "Member", "Admin"]);
    await userEvent.click(screen.getByTestId("scope-member-ana-role-admin"));
    expect(api.changeRole).not.toHaveBeenCalled();
    await confirm();
    expect(api.changeRole).toHaveBeenCalledWith(SCOPE, "ana", "admin");
  });

  it("confirms a suspend and a removal", async () => {
    const api = fakeApi(ADMIN);
    await show(api);
    await openMenu("ana");
    await userEvent.click(
      await screen.findByTestId("scope-member-ana-suspend"),
    );
    await confirm();
    expect(api.setStatus).toHaveBeenCalledWith(SCOPE, "ana", "suspended");
    await openMenu("ana");
    await userEvent.click(await screen.findByTestId("scope-member-ana-remove"));
    await confirm();
    expect(api.remove).toHaveBeenCalledWith(SCOPE, "ana");
  });

  it("offers resume for a suspended member", async () => {
    await show(fakeApi(ADMIN, [member("bo", "viewer", "suspended")]));
    await openMenu("bo");
    expect(await screen.findByTestId("scope-member-bo-resume")).toBeTruthy();
    expect(byId("scope-member-bo-suspend")).toBeNull();
  });

  it("shows the server's refusal of a change as its own notice", async () => {
    const api = fakeApi(ADMIN);
    vi.mocked(api.remove).mockRejectedValueOnce(
      new ScopeMembersError("last_owner", 409),
    );
    await show(api);
    await openMenu("ana");
    await userEvent.click(await screen.findByTestId("scope-member-ana-remove"));
    await confirm();
    expect(
      (await screen.findByTestId("scope-members-notice")).textContent,
    ).toContain("last owner");
  });
});

describe("explicit states, never a fallback", () => {
  it("names a member whose role the scope does not define, and offers no action on them", async () => {
    await show(
      fakeApi(ADMIN, [member("ana", "member"), member("zed", "super_admin")]),
    );
    expect(byId("scope-members-contract-problems")?.textContent).toContain(
      "super_admin",
    );
    expect(byId("scope-member-zed-actions")).toBeNull();
    expect(byId("scope-member-ana-actions")).not.toBeNull();
  });

  it("offers no change when the actor's own role is not defined here", async () => {
    await show(fakeApi({ ...ADMIN, role_name: "ghost" }));
    expect(byId("scope-members-actor-role-unknown")).not.toBeNull();
    expect(button("scope-members-invite").disabled).toBe(true);
    expect(byId("scope-member-ana-actions")).toBeNull();
  });

  it("shows the refusal of the scope's answer as its own state", async () => {
    await show(fakeApi(new ScopeMembersError("forbidden", 403)));
    expect(byId("scope-members-error")?.textContent).toContain(
      "You do not have the permission",
    );
  });

  it("says the person is not a member (an operator on an org), with no list and no Invite", async () => {
    const api = fakeApi(new ScopeMembersError("not_member", 404));
    await show(api);
    expect(byId("scope-members-not-member")?.textContent).toContain(
      "You are not a member of Acme.",
    );
    expect(byId("scope-members-error")).toBeNull();
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByText(/Invite/)).toBeNull();
    expect(api.members).not.toHaveBeenCalled();
  });

  it("refuses a malformed scope and asks the API nothing", async () => {
    const api = fakeApi(ADMIN);
    await show(api, "tenant:acme");
    expect(byId("scope-members-error")?.textContent).toContain(
      "is not a scope",
    );
    expect(api.me).not.toHaveBeenCalled();
  });

  it("disables every admin action once the step-up window is over", async () => {
    await show(fakeApi({ ...ADMIN, step_up_until: NOW - 1 }));
    expect(byId("scope-members-reauth")).not.toBeNull();
    for (const id of ["scope-members-invite", "scope-member-ana-actions"])
      expect(off(id), id).toBe(true);
  });

  it("disables them when the window ends on its own: a timer, and on focus", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await show(fakeApi({ ...ADMIN, step_up_until: NOW + 10 }));
    expect(off("scope-member-ana-actions")).toBe(false);
    clock = NOW + 11;
    await act(async () => {
      vi.advanceTimersByTime(STEP_UP_TICK_MS);
    });
    expect(byId("scope-members-reauth")).not.toBeNull();
    expect(off("scope-member-ana-actions")).toBe(true);
  });

  it("re-checks the window when the window gets focus", async () => {
    await show(fakeApi({ ...ADMIN, step_up_until: NOW + 10 }));
    clock = NOW + 11;
    await act(async () => {
      fireEvent.focus(window);
    });
    expect(off("scope-member-ana-actions")).toBe(true);
  });
});

it("never says the internal word on the screen", async () => {
  await show(fakeApi(ADMIN));
  expect(document.body.textContent?.toLowerCase()).not.toContain("tenant");
});

describe("the step-up banner's Sign in again action (the host's)", () => {
  it("shows a Sign in again button when the host gives onSignInAgain, and calls it", async () => {
    const onSignInAgain = vi.fn();
    render(
      <ScopeMembersScreen
        api={fakeApi({ ...ADMIN, step_up_until: NOW - 1 })}
        scope={SCOPE}
        label="Acme"
        nowSeconds={nowSeconds}
        onSignInAgain={onSignInAgain}
      />,
    );
    const banner = await screen.findByTestId("scope-members-reauth");
    await userEvent.click(
      within(banner).getByRole("button", { name: "Sign in again" }),
    );
    expect(onSignInAgain).toHaveBeenCalledTimes(1);
  });

  it("without the prop the banner has no button (as before)", async () => {
    await show(fakeApi({ ...ADMIN, step_up_until: NOW - 1 }));
    const banner = screen.getByTestId("scope-members-reauth");
    expect(within(banner).queryByRole("button")).toBeNull();
  });

  it("no banner, so no button, while the sign-in is recent", async () => {
    render(
      <ScopeMembersScreen
        api={fakeApi(ADMIN)}
        scope={SCOPE}
        label="Acme"
        nowSeconds={nowSeconds}
        onSignInAgain={() => undefined}
      />,
    );
    await screen.findByRole("list", { name: "Members" });
    expect(screen.queryByRole("button", { name: "Sign in again" })).toBeNull();
  });
});

describe("the Activity tab as the approved board (Members polish)", () => {
  it("draws a member's status badge at 12 px, bold, as the board", async () => {
    await show(fakeApi(ADMIN));
    const badge = screen.getAllByText("Active")[0];
    expect(badge.className).toContain("font-bold");
    expect(badge.className).toContain("px-2.5");
  });

  it("names the org page's place chip 'Organisation', not the org's name", async () => {
    await show(fakeApi(ADMIN));
    await openActivity();
    const panel = await screen.findByTestId("scope-members-audit");
    await waitFor(() =>
      expect(within(panel).getAllByText("Organisation").length).toBeGreaterThan(
        0,
      ),
    );
    expect(within(panel).queryByText("Acme")).toBeNull();
  });

  it("keeps the org's name in the sentences: only the chip says Organisation", async () => {
    const api = fakeApi(ADMIN);
    vi.mocked(api.audit).mockResolvedValueOnce({
      entries: [
        {
          at: "2026-12-04T01:00:00Z",
          actor: "sub-a",
          action: "member.suspend",
          scope: SCOPE,
          target: "sub-b",
        },
      ],
    });
    await show(api);
    await openActivity();
    const panel = await screen.findByTestId("scope-members-audit");
    await waitFor(() =>
      expect(panel.textContent).toContain(
        "cannot sign in to Acme until resumed",
      ),
    );
    expect(within(panel).getByText("Organisation")).toBeTruthy();
  });

  it("says under the list that the tab loads when it opens", async () => {
    await show(fakeApi(ADMIN));
    await openActivity();
    expect(
      await screen.findByText(
        "This tab loads when you open it, so the members list never waits for it.",
      ),
    ).toBeTruthy();
  });
});

describe("an invited member's expiry (never NaN on the screen)", () => {
  const invited = (expires: unknown): Membership => ({
    ...member("sam", "member", "invited"),
    invite_expires_at: expires as number,
  });

  it.each<[string, unknown]>([
    ["missing", undefined],
    ["unreadable", "2026-12-16T00:00:00Z"],
  ])(
    "shows Invited with no 'ends' line when the expiry is %s",
    async (_what, expires) => {
      await show(fakeApi(ADMIN, [invited(expires)]));
      expect(document.body.textContent).toContain("Invited");
      expect(document.body.textContent).not.toContain("NaN");
      expect(document.body.textContent).not.toContain("Invitation ends");
    },
  );

  it("says 'Invitation ended' when the expiry has passed", async () => {
    await show(fakeApi(ADMIN, [invited(NOW - 60)]));
    expect(document.body.textContent).toContain("Invitation ended");
  });
});
