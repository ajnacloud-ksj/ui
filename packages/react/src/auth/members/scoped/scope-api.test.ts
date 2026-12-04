import { describe, expect, it, vi } from "vitest";

import {
  scopeMembersApi,
  ScopeMembersError,
  scopeMembersErrorMessage,
} from "./scope-api";

function fakeFetch(status: number, body: unknown) {
  return vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(
    async () =>
      new Response(body === undefined ? null : JSON.stringify(body), {
        status,
        headers: { "Content-Type": "application/json" },
      }),
  );
}

describe("scopeMembersApi", () => {
  it("reads the scopes of one org from the host's API base", async () => {
    const fetch = fakeFetch(200, {
      scopes: [{ scope: "org:acme", kind: "org", label: "Acme" }],
    });
    const api = scopeMembersApi({ apiBase: "/api", fetch });
    expect(await api.scopes("acme")).toHaveLength(1);
    expect(fetch.mock.calls[0][0]).toBe("/api/v1/scopes?org=acme");
  });

  it("passes the scope id through, encoded, never rebuilt", async () => {
    const fetch = fakeFetch(200, { members: [] });
    await scopeMembersApi({ apiBase: "", fetch }).members("app:acme:pharma_qr");
    expect(fetch.mock.calls[0][0]).toBe(
      "/v1/scopes/app%3Aacme%3Apharma_qr/members",
    );
  });

  it("sends each change with the agreed verb, body and the CSRF value", async () => {
    const fetch = fakeFetch(200, {});
    const api = scopeMembersApi({ apiBase: "", fetch, csrf: () => "c1" });
    await api.invite("org:acme", {
      email: "new@example.test",
      role_name: "viewer",
      expires_in_days: 7,
    });
    await api.changeRole("org:acme", "s1", "admin");
    await api.setStatus("org:acme", "s1", "suspended");
    const calls = fetch.mock.calls.map(([url, init]) => [
      init?.method,
      url,
      init?.body,
    ]);
    expect(calls).toEqual([
      [
        "POST",
        "/v1/scopes/org%3Aacme/invites",
        JSON.stringify({
          email: "new@example.test",
          role_name: "viewer",
          expires_in_days: 7,
        }),
      ],
      [
        "PATCH",
        "/v1/scopes/org%3Aacme/members/s1",
        JSON.stringify({ role_name: "admin" }),
      ],
      [
        "PATCH",
        "/v1/scopes/org%3Aacme/members/s1",
        JSON.stringify({ status: "suspended" }),
      ],
    ]);
    expect(
      (fetch.mock.calls[0][1]?.headers as Record<string, string>)[
        "X-Ajna-CSRF"
      ],
    ).toBe("c1");
  });

  it("removes with DELETE and accepts an empty answer", async () => {
    const fetch = vi.fn(async () => new Response(null, { status: 204 }));
    await scopeMembersApi({ apiBase: "", fetch }).remove("org:acme", "s1");
    expect(fetch.mock.calls[0]).toEqual([
      "/v1/scopes/org%3Aacme/members/s1",
      expect.objectContaining({ method: "DELETE" }),
    ]);
  });

  it("passes a contract code through", async () => {
    const api = scopeMembersApi({
      apiBase: "",
      fetch: fakeFetch(403, { code: "reauth" }),
    });
    await expect(api.me("org:acme")).rejects.toMatchObject({
      code: "reauth",
      status: 403,
    });
  });

  it("names a code outside the contract instead of mapping it", async () => {
    const api = scopeMembersApi({
      apiBase: "",
      fetch: fakeFetch(500, { code: "kaboom" }),
    });
    const error = await api.me("org:acme").catch((e: unknown) => e);
    expect(error).toMatchObject({ code: "unexpected", raw: "kaboom" });
    expect(scopeMembersErrorMessage(error)).toBe(
      "Unexpected answer from the platform (kaboom).",
    );
  });

  it("reports no answer as a network error", async () => {
    const api = scopeMembersApi({
      apiBase: "",
      fetch: vi.fn(async () => {
        throw new TypeError("offline");
      }),
    });
    await expect(api.scopes()).rejects.toMatchObject({ code: "network" });
  });
});

it("has one sentence for every contract code", () => {
  for (const code of [
    "reauth",
    "forbidden",
    "version_conflict",
    "unknown_role",
    "unknown_capability",
    "unknown_scope",
    "above_own_role",
    "last_owner",
    "invite_exists",
    "not_member",
    "base_role_read_only",
  ] as const) {
    expect(scopeMembersErrorMessage(new ScopeMembersError(code))).toMatch(
      /\.$/,
    );
  }
});
