import { describe, expect, it, vi } from "vitest";

import { UNEXPECTED_ANSWER_MESSAGE } from "../../shared/platform-request";
import {
  loadScopeEnv,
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
  it("sends the host's env on every call, after any query of its own", async () => {
    const fetch = fakeFetch(200, { entries: [] });
    const api = scopeMembersApi({ env: "prod", apiBase: "", fetch });
    await api.audit("org:acme", "c2");
    await api.me("org:acme");
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([
      "/v1/scopes/org%3Aacme/audit?cursor=c2&env=prod",
      "/v1/scopes/org%3Aacme/me?env=prod",
    ]);
  });

  it.each([undefined, "", "staging"])(
    "refuses to build without a known env (%s), by name",
    (env) => {
      expect(() =>
        scopeMembersApi({
          env: env as unknown as "dev",
          apiBase: "",
          fetch: fakeFetch(200, {}),
        }),
      ).toThrow(/needs env "dev" or "prod"/);
    },
  );

  it("reads the scopes of one org from the host's API base", async () => {
    const fetch = fakeFetch(200, {
      scopes: [{ scope: "org:acme", kind: "org", label: "Acme" }],
    });
    const api = scopeMembersApi({ env: "dev", apiBase: "/api", fetch });
    expect(await api.scopes("acme")).toHaveLength(1);
    expect(fetch.mock.calls[0][0]).toBe("/api/v1/scopes?org=acme&env=dev");
  });

  it("passes the scope id through, encoded, never rebuilt", async () => {
    const fetch = fakeFetch(200, { members: [] });
    await scopeMembersApi({ env: "dev", apiBase: "", fetch }).members(
      "app:acme:pharma_qr",
    );
    expect(fetch.mock.calls[0][0]).toBe(
      "/v1/scopes/app%3Aacme%3Apharma_qr/members?env=dev",
    );
  });

  it("sends each change with the agreed verb, body and the CSRF value", async () => {
    const fetch = fakeFetch(200, {});
    const api = scopeMembersApi({
      env: "dev",
      apiBase: "",
      fetch,
      csrf: () => "c1",
    });
    await api.invite("org:acme", {
      email: "new@example.test",
      role_name: "viewer",
      expires_in_days: 7,
    });
    await api.changeRole("org:acme", "s1", "admin");
    await api.setStatus("org:acme", "s1", "suspended");
    await api.setStatus("org:acme", "s1", "active");
    const calls = fetch.mock.calls.map(([url, init]) => [
      init?.method,
      url,
      init?.body,
    ]);
    expect(calls).toEqual([
      [
        "POST",
        "/v1/scopes/org%3Aacme/invites?env=dev",
        JSON.stringify({
          email: "new@example.test",
          role_name: "viewer",
          expires_in_days: 7,
        }),
      ],
      [
        "PUT",
        "/v1/scopes/org%3Aacme/members/s1/role?env=dev",
        JSON.stringify({ role_name: "admin" }),
      ],
      ["POST", "/v1/scopes/org%3Aacme/members/s1/suspend?env=dev", undefined],
      ["POST", "/v1/scopes/org%3Aacme/members/s1/resume?env=dev", undefined],
    ]);
    expect(
      (fetch.mock.calls[0][1]?.headers as Record<string, string>)[
        "X-Ajna-CSRF"
      ],
    ).toBe("c1");
  });

  it("removes with DELETE and accepts an empty answer", async () => {
    const fetch = vi.fn(async () => new Response(null, { status: 204 }));
    await scopeMembersApi({
      env: "dev",
      apiBase: "",
      fetch,
      csrf: () => "c1",
    }).remove("org:acme", "s1");
    expect(fetch.mock.calls[0]).toEqual([
      "/v1/scopes/org%3Aacme/members/s1?env=dev",
      expect.objectContaining({ method: "DELETE" }),
    ]);
  });

  it("accepts the caller's own invitation with a POST and the CSRF value (ui #68)", async () => {
    const fetch = fakeFetch(200, {
      scope: "app:acme:pm",
      sub: "me",
      status: "active",
    });
    await scopeMembersApi({
      env: "dev",
      apiBase: "/api",
      fetch,
      csrf: () => "c1",
    }).accept("app:acme:pm");
    expect(fetch.mock.calls[0][0]).toBe(
      "/api/v1/scopes/app%3Aacme%3Apm/invites/accept?env=dev",
    );
    const init = fetch.mock.calls[0][1];
    expect(init?.method).toBe("POST");
    expect((init?.headers as Record<string, string>)["X-Ajna-CSRF"]).toBe("c1");
  });

  it.each([
    [
      "invite_expired",
      410,
      "This invitation has ended. Ask an admin to invite you again.",
    ],
    ["already_member", 409, "You are already a member here."],
  ])("names the accept's %s answer", async (code, status, text) => {
    const error = await scopeMembersApi({
      env: "dev",
      apiBase: "",
      fetch: fakeFetch(status, { code }),
      csrf: () => "c1",
    })
      .accept("app:acme:pm")
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ScopeMembersError);
    expect(scopeMembersErrorMessage(error)).toBe(text);
  });

  it("knows the cockpit's 503 membership_unavailable by name, never 'does not know'", async () => {
    const error = await scopeMembersApi({
      env: "dev",
      apiBase: "",
      fetch: fakeFetch(503, { code: "membership_unavailable", error: "down" }),
    })
      .members("org:acme")
      .catch((e: unknown) => e);
    expect(error).toMatchObject({
      code: "membership_unavailable",
      status: 503,
      raw: null,
    });
    expect(scopeMembersErrorMessage(error)).toBe(
      "Members and roles are not available right now. Try again in a few minutes.",
    );
  });

  it("refuses a write with no CSRF value and sends nothing", async () => {
    const fetch = fakeFetch(200, {});
    const api = scopeMembersApi({
      env: "dev",
      apiBase: "",
      fetch,
      csrf: () => null,
    });
    const error = await api.remove("org:acme", "s1").catch((e: unknown) => e);
    expect(error).toMatchObject({ code: "csrf_missing" });
    expect(scopeMembersErrorMessage(error)).toContain("Sign in again");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("reads with no CSRF value (a GET sends none)", async () => {
    const fetch = fakeFetch(200, { members: [] });
    await scopeMembersApi({
      env: "dev",
      apiBase: "",
      fetch,
      csrf: () => null,
    }).members("org:acme");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("saves a role with its expected version and reads its versions and the menu", async () => {
    const fetch = fakeFetch(200, { versions: [], capabilities: [] });
    const api = scopeMembersApi({
      env: "dev",
      apiBase: "/api",
      fetch,
      csrf: () => "c1",
    });
    await api.putRole("app:acme:pharma_qr", "packer", {
      base: "member",
      capabilities: ["app.picking.write"],
      expected_version: 0,
    });
    await api.roleVersions("app:acme:pharma_qr", "packer");
    await api.capabilityMenu("pharma_qr", "acme");
    expect(
      fetch.mock.calls.map(([url, init]) => [init?.method, url, init?.body]),
    ).toEqual([
      [
        "PUT",
        "/api/v1/scopes/app%3Aacme%3Apharma_qr/roles/packer?env=dev",
        JSON.stringify({
          base: "member",
          capabilities: ["app.picking.write"],
          expected_version: 0,
        }),
      ],
      [
        "GET",
        "/api/v1/scopes/app%3Aacme%3Apharma_qr/roles/packer/versions?env=dev",
        undefined,
      ],
      [
        "GET",
        "/api/v1/apps/pharma_qr/capability-menu?org=acme&env=dev",
        undefined,
      ],
    ]);
  });

  it("passes a contract code through", async () => {
    const api = scopeMembersApi({
      env: "dev",
      apiBase: "",
      fetch: fakeFetch(403, { code: "reauth" }),
    });
    await expect(api.me("org:acme")).rejects.toMatchObject({
      code: "reauth",
      status: 403,
    });
  });

  it("keeps a code outside the contract on the error, never mapped and never in the text", async () => {
    const api = scopeMembersApi({
      env: "dev",
      apiBase: "",
      fetch: fakeFetch(500, { code: "kaboom" }),
    });
    const error = await api.me("org:acme").catch((e: unknown) => e);
    expect(error).toMatchObject({ code: "unexpected", raw: "kaboom" });
    expect(scopeMembersErrorMessage(error)).toBe(UNEXPECTED_ANSWER_MESSAGE);
  });

  it("reports no answer as a network error", async () => {
    const api = scopeMembersApi({
      env: "dev",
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

describe("loadScopeEnv", () => {
  it.each(["dev", "prod"])(
    "reads the host's env (%s) from its own config, with no env",
    async (env) => {
      const fetch = fakeFetch(200, { env, passwordPolicy: null });
      expect(await loadScopeEnv({ apiBase: "/api", fetch })).toBe(env);
      expect(fetch.mock.calls[0][0]).toBe("/api/v1/auth/config");
    },
  );

  it("passes the host's 503 unknown_env through by name", async () => {
    const fetch = fakeFetch(503, { code: "unknown_env" });
    await expect(loadScopeEnv({ apiBase: "", fetch })).rejects.toMatchObject({
      code: "unknown_env",
      status: 503,
    });
  });

  it.each([{}, { env: "staging" }, { env: null }])(
    "refuses an answer without a known env (%j)",
    async (body) => {
      await expect(
        loadScopeEnv({ apiBase: "", fetch: fakeFetch(200, body) }),
      ).rejects.toMatchObject({ code: "unexpected", raw: "no env" });
    },
  );
});
