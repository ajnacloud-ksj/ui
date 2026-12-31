/**
 * The owner's case on Ibex dev (12-10): an org owner invited themselves to Plant Manager, pressed
 * Accept, and the page showed only a red box with a raw code (the roles read of the reload hit a
 * cold cockpit: 502 scope_relay_unreachable). The client tries a read once more; the screen here:
 * a slow first load says "Still loading…"; a failed load is a plain sentence with the code only
 * on an attribute; a slow change says so and shows the true list; a person who pressed Accept
 * ends accepted, or with the slow sentence and the true list; a late answer of an earlier read
 * never replaces a newer one.
 */
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  type ScopeMembersApi,
  ScopeMembersError,
  SLOW_CHANGE_MESSAGE,
} from "./scope-api";
import type { Me, Membership, RoleDefinition } from "./scope-contract";
import {
  ScopeMembersScreen,
  STILL_LOADING_AFTER_MS,
} from "./scope-members-screen";

const APP = "app:acme:plantmanager";
const ORG = "org:acme";
const NOW = 1_800_000_000;
const MANAGE = [
  "members.read",
  "members.invite",
  "members.role.assign",
  "members.remove",
  "members.suspend",
];
const role = (name: string, base: RoleDefinition["base"]): RoleDefinition => ({
  scope: APP,
  name,
  base,
  capabilities: [],
  version: 1,
  updated_by: "sub-a",
  updated_at: "2026-12-10T00:00:00Z",
});
const ROLES = ["viewer", "member", "admin", "owner"].map((n) =>
  role(n, n as RoleDefinition["base"]),
);
const person = (
  sub: string,
  status: Membership["status"] = "active",
  role_name = "member",
): Membership => ({
  scope: APP,
  sub,
  email: `${sub}@example.test`,
  role_name,
  status,
  granted_by: "sub-a",
  granted_at: "2026-12-10T00:00:00Z",
});
const OWNER_ORG: Me = {
  scope: ORG,
  role_name: "owner",
  capabilities: MANAGE,
  step_up_until: NOW + 600,
};
const OWNER_APP: Me = { ...OWNER_ORG, scope: APP };
const slow = () => new ScopeMembersError("scope_relay_unreachable", 502);

/** The org owner's world: not an app member until the accept, then the app's owner. */
function ownerApi() {
  let accepted = false;
  const api = {
    scopes: vi.fn(),
    me: vi.fn(async (scope: string) => {
      if (scope === ORG) return OWNER_ORG;
      if (!accepted) throw new ScopeMembersError("not_member", 404);
      return OWNER_APP;
    }),
    members: vi.fn(async () =>
      accepted
        ? [person("ana"), person("me", "active", "owner")]
        : [person("ana")],
    ),
    roles: vi.fn(async () => ROLES),
    audit: vi.fn(),
    invite: vi.fn(async () => person("me", "invited", "owner")),
    changeRole: vi.fn(),
    changeRoles: vi.fn(),
    setStatus: vi.fn(),
    remove: vi.fn(),
    roleVersions: vi.fn(),
    putRole: vi.fn(),
    capabilityMenu: vi.fn(),
    accept: vi.fn(async () => {
      accepted = true;
      return person("me", "active", "owner");
    }),
  };
  return {
    api: api as unknown as ScopeMembersApi & typeof api,
    /** The change went through on the server, but the answer did not come back. */
    acceptLost: () =>
      api.accept.mockImplementationOnce(async () => {
        accepted = true;
        throw slow();
      }),
  };
}

function show(api: ScopeMembersApi) {
  render(
    <ScopeMembersScreen
      api={api}
      scope={APP}
      orgScope={ORG}
      label="Plant Manager"
      nowSeconds={() => NOW}
    />,
  );
}
async function shown(api: ScopeMembersApi) {
  show(api);
  await waitFor(() =>
    expect(screen.queryByText(/Loading members…|Still loading…/)).toBeNull(),
  );
}
const byId = (id: string) => screen.queryByTestId(id);

let consoleError: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  consoleError.mockRestore();
  vi.useRealTimers();
});

describe("a slow first load", () => {
  it(`says "Still loading…" after ${STILL_LOADING_AFTER_MS} ms, then shows the list`, async () => {
    vi.useFakeTimers({ shouldAdvanceTime: false });
    const { api } = ownerApi();
    let release: () => void = () => {};
    api.roles.mockImplementationOnce(
      () =>
        new Promise<RoleDefinition[]>((resolve) => {
          release = () => resolve(ROLES);
        }),
    );
    show(api);
    expect(screen.getByText("Loading members…")).toBeTruthy();
    await act(() => vi.advanceTimersByTimeAsync(STILL_LOADING_AFTER_MS - 1));
    expect(screen.queryByText("Still loading…")).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(screen.getByText("Still loading…")).toBeTruthy();
    expect(byId("scope-members-error")).toBeNull();
    await act(async () => release());
    expect(screen.getByText("ana@example.test")).toBeTruthy();
    expect(screen.queryByText("Still loading…")).toBeNull();
  });
});

describe("a load that failed after the client's second try", () => {
  it("is a plain sentence; the code is on the banner's attribute and one console line", async () => {
    const { api } = ownerApi();
    api.roles.mockRejectedValueOnce(slow());
    await shown(api);
    const banner = byId("scope-members-error");
    expect(banner).not.toBeNull();
    expect(banner?.getAttribute("data-error-code")).toBe(
      "scope_relay_unreachable",
    );
    expect(banner?.textContent).not.toMatch(/scope_relay|Unexpected answer/);
    expect(consoleError).toHaveBeenCalledTimes(1);
    expect(String(consoleError.mock.calls[0])).toContain(
      "scope_relay_unreachable",
    );
  });

  it("an answer outside the contract keeps its raw code off the screen too", async () => {
    const { api } = ownerApi();
    api.roles.mockRejectedValueOnce(
      new ScopeMembersError("unexpected", 500, "kaboom"),
    );
    await shown(api);
    const banner = byId("scope-members-error");
    expect(banner?.getAttribute("data-error-code")).toBe("kaboom");
    expect(document.body.textContent).not.toContain("kaboom");
  });
});

describe("a change whose answer was slow", () => {
  it("an invite: the slow sentence, and the list read again shows the true state", async () => {
    const { api } = ownerApi();
    api.invite.mockImplementationOnce(async () => {
      api.members.mockImplementation(async () => [
        person("ana"),
        person("new", "invited", "viewer"),
      ]);
      throw slow();
    });
    await shown(api);
    await userEvent.click(screen.getByTestId("scope-members-invite"));
    await userEvent.type(
      screen.getByTestId("scope-invite-email"),
      "new@example.test",
    );
    await userEvent.selectOptions(screen.getByTestId("scope-invite-days"), "7");
    await userEvent.click(screen.getByTestId("scope-invite-submit"));
    await userEvent.click(
      await screen.findByTestId("scope-members-confirm-ok"),
    );
    expect(api.invite).toHaveBeenCalledTimes(1);
    await screen.findByText("new@example.test");
    const notice = byId("scope-members-notice");
    expect(notice?.textContent).toBe(SLOW_CHANGE_MESSAGE);
    expect(notice?.getAttribute("data-error-code")).toBe(
      "scope_relay_unreachable",
    );
  });
});

describe("a person who pressed Accept", () => {
  async function pressAccept(api: ScopeMembersApi) {
    await shown(api);
    await userEvent.click(screen.getByTestId("scope-members-accept"));
  }

  it("the accept answer was slow: the slow sentence, and the true list (here: accepted)", async () => {
    const { api, acceptLost } = ownerApi();
    acceptLost();
    await pressAccept(api);
    await screen.findByText("me@example.test");
    expect(byId("scope-members-notice")?.textContent).toBe(SLOW_CHANGE_MESSAGE);
    expect(byId("scope-members-via-org")).toBeNull();
    expect(api.accept).toHaveBeenCalledTimes(1);
  });

  it("the accept answer was slow and nothing changed: the slow sentence and Accept again", async () => {
    const { api } = ownerApi();
    api.accept.mockRejectedValueOnce(slow());
    await pressAccept(api);
    await waitFor(() =>
      expect(byId("scope-members-notice")?.textContent).toBe(
        SLOW_CHANGE_MESSAGE,
      ),
    );
    // The list was read again (the org owner's view), and Accept is still offered.
    await waitFor(() => expect(api.me).toHaveBeenCalledWith(APP));
    expect(byId("scope-members-accept")).not.toBeNull();
    expect(screen.getByText("ana@example.test")).toBeTruthy();
  });

  it("accepted, then the reload failed: it still says they are a member, and the error is plain", async () => {
    const { api } = ownerApi();
    await shown(api);
    api.roles.mockRejectedValueOnce(slow());
    await userEvent.click(screen.getByTestId("scope-members-accept"));
    await screen.findByTestId("scope-members-error");
    expect(byId("scope-members-accepted")?.textContent).toContain(
      "You are now a member of Plant Manager.",
    );
    expect(document.body.textContent).not.toContain("scope_relay");
  });

  it("a late answer of the read before the accept never replaces the accepted state", async () => {
    const { api } = ownerApi();
    await shown(api);
    // The self-invite's list read is slow; the person presses Accept before it answers.
    let lateMembers: () => void = () => {};
    api.members.mockImplementationOnce(
      () =>
        new Promise<Membership[]>((resolve) => {
          lateMembers = () => resolve([person("ana")]);
        }),
    );
    await userEvent.click(screen.getByTestId("scope-members-invite"));
    await userEvent.type(
      screen.getByTestId("scope-invite-email"),
      "me@example.test",
    );
    await userEvent.selectOptions(screen.getByTestId("scope-invite-days"), "7");
    await userEvent.click(screen.getByTestId("scope-invite-submit"));
    await userEvent.click(
      await screen.findByTestId("scope-members-confirm-ok"),
    );
    await userEvent.click(screen.getByTestId("scope-members-accept"));
    expect(api.accept).toHaveBeenCalledTimes(1);
    await screen.findByText("me@example.test");
    await act(async () => lateMembers());
    expect(screen.getByText("me@example.test")).toBeTruthy();
    expect(byId("scope-members-via-org")).toBeNull();
    expect(byId("scope-members-accepted")).not.toBeNull();
  });
});
