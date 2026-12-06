import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { type ScopeMembersApi, ScopeMembersError } from "./scope-api";
import type { ScopeEntry } from "./scope-contract";
import { ScopedMembers } from "./scoped-members";

const SCOPES: ScopeEntry[] = [
  { scope: "org:acme", kind: "org", label: "Acme" },
  {
    scope: "app:acme:pharma_qr",
    kind: "app",
    label: "Pharma QR in Acme",
    app_name: "pharma-qr",
  },
];

function fakeApi(scopes: ScopeEntry[] | Error): ScopeMembersApi {
  return {
    scopes: vi.fn(async () => {
      if (scopes instanceof Error) throw scopes;
      return scopes;
    }),
    // The screen's first read: a person with no capability, so it stops there.
    me: vi.fn(async (scope: string) => ({
      scope,
      role_name: "viewer",
      capabilities: [],
    })),
    members: vi.fn(),
    roles: vi.fn(),
    audit: vi.fn(),
    invite: vi.fn(),
    changeRole: vi.fn(),
    setStatus: vi.fn(),
    remove: vi.fn(),
    roleVersions: vi.fn(),
    putRole: vi.fn(),
    capabilityMenu: vi.fn(),
  };
}

describe("ScopedMembers: the scope id comes only from the API", () => {
  it("opens the org's listed scope with its label, unchanged", async () => {
    const api = fakeApi(SCOPES);
    render(<ScopedMembers api={api} place={{ kind: "org", org: "acme" }} />);
    expect(
      (await screen.findByTestId("scope-members-no-permission")).textContent,
    ).toContain("Members: Acme");
    expect(api.scopes).toHaveBeenCalledWith("acme");
    expect(api.me).toHaveBeenCalledWith("org:acme");
  });

  it("finds an app by its NAME and uses the backend's id (never built here)", async () => {
    const api = fakeApi(SCOPES);
    render(
      <ScopedMembers
        api={api}
        place={{ kind: "app", org: "acme", app: "pharma-qr" }}
      />,
    );
    await screen.findByTestId("scope-members-no-permission");
    expect(api.me).toHaveBeenCalledWith("app:acme:pharma_qr");
  });

  it("asks for the platform with no org and uses the one the API lists", async () => {
    const api = fakeApi([
      { scope: "platform", kind: "platform", label: "Platform" },
    ]);
    render(<ScopedMembers api={api} place={{ kind: "platform" }} />);
    await screen.findByTestId("scope-members-no-permission");
    expect(api.scopes).toHaveBeenCalledWith(undefined);
    expect(api.me).toHaveBeenCalledWith("platform");
  });

  it.each([
    [
      "an app the org does not have",
      { kind: "app" as const, org: "acme", app: "greenbox" },
    ],
    [
      "the platform for a person who is not an operator",
      { kind: "platform" as const },
    ],
  ])("shows an explicit state for %s, and opens nothing", async (_n, place) => {
    const api = fakeApi(SCOPES);
    render(<ScopedMembers api={api} place={place} />);
    expect(
      (await screen.findByTestId("scope-members-error")).textContent,
    ).toContain("You cannot open the members");
    expect(api.me).not.toHaveBeenCalled();
  });

  it("shows the API's refusal of the scope list as its own state", async () => {
    render(
      <ScopedMembers
        api={fakeApi(new ScopeMembersError("forbidden", 403))}
        place={{ kind: "org", org: "acme" }}
      />,
    );
    expect(
      (await screen.findByTestId("scope-members-error")).textContent,
    ).toContain("You do not have the permission");
  });
});
