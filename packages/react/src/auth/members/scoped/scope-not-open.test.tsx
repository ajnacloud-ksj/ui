/**
 * scope_not_open (cockpit #1397 and its follow-up): a scope the caller holds NO active grant in
 * (an app with no active install, a non-member) answers 403 scope_not_open on the gated routes.
 * contract/scope_not_open_contract.json is a BYTE COPY of the cockpit's
 * tests/fixtures/scope_not_open_contract.json (commit a7e0efa6, sha256 eb889746…), written from
 * the real routes, relay resolver and transport. /me never answers scope_not_open: it stays
 * 404 not_member, so the org route of the Members screen keeps working.
 */
import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import contract from "./contract/scope_not_open_contract.json";
import {
  scopeMembersApi,
  ScopeMembersError,
  scopeMembersErrorMessage,
} from "./scope-api";
import type { Me } from "./scope-contract";
import { ScopeMembersScreen } from "./scope-members-screen";

const APP = "app:acme:plantmanager";
const ORG = "org:acme";
const NOW = 1_800_000_000;
const NOT_OPEN = "This org or app does not exist, or you cannot open it.";

type Case = { status: number; body: Record<string, unknown> };
const cases = contract.cases as Record<string, Case>;

function answer(c: Case) {
  return vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(
    async () =>
      new Response(JSON.stringify(c.body), {
        status: c.status,
        headers: { "Content-Type": "application/json" },
      }),
  );
}
const client = (c: Case) =>
  scopeMembersApi({ env: "dev", apiBase: "", fetch: answer(c) });

describe("the cockpit's scope_not_open answers (fixture from the real handler)", () => {
  it.each(["uninstalled_app_leftover_member_members", "non_member_members"])(
    "%s: the members read is scope_not_open, named 'does not exist, or you cannot open it'",
    async (name) => {
      const error = await client(cases[name])
        .members(APP)
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ScopeMembersError);
      expect(error).toMatchObject({ code: "scope_not_open", status: 403 });
      expect(scopeMembersErrorMessage(error)).toBe(NOT_OPEN);
    },
  );

  it.each(["uninstalled_app_leftover_member_me", "non_member_me"])(
    "%s: /me stays 404 not_member (the org route keeps working)",
    async (name) => {
      const error = await client(cases[name])
        .me(APP)
        .catch((e: unknown) => e);
      expect(error).toMatchObject({ code: "not_member", status: 404 });
    },
  );

  it("member_without_capability_members: forbidden + capability keeps the permission sentence", async () => {
    const error = await client(cases.member_without_capability_members)
      .members(APP)
      .catch((e: unknown) => e);
    expect(error).toMatchObject({ code: "forbidden", status: 403 });
    expect(scopeMembersErrorMessage(error)).toBe(
      "You do not have the permission to do this here.",
    );
  });
});

describe("the Members screen with scope_not_open", () => {
  it("an org admin on an app with no active install: the org route reads the list, and the refusal names the scope", async () => {
    const orgAdmin: Me = {
      scope: ORG,
      role_name: "admin",
      capabilities: ["members.read", "members.invite"],
      step_up_until: NOW + 600,
    };
    const api = {
      scopes: vi.fn(),
      me: vi.fn(async (scope: string) => {
        if (scope === ORG) return orgAdmin;
        throw new ScopeMembersError("not_member", 404);
      }),
      members: vi.fn(async () => {
        throw new ScopeMembersError("scope_not_open", 403);
      }),
      roles: vi.fn(async () => []),
      audit: vi.fn(),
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
    render(
      <ScopeMembersScreen
        api={api}
        scope={APP}
        orgScope={ORG}
        label="Plant Manager"
        nowSeconds={() => NOW}
      />,
    );
    await waitFor(() =>
      expect(screen.getByTestId("scope-members-error").textContent).toContain(
        NOT_OPEN,
      ),
    );
    expect(document.body.textContent).not.toContain("does not know");
  });
});
