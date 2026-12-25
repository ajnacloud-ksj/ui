import { describe, expect, it, vi } from "vitest";

import {
  passwordRuleProblems,
  passwordRuleText,
} from "../shared/password-rule";
import { UNEXPECTED_ANSWER_MESSAGE } from "../shared/platform-request";
import { fakeOneTimeCode, fakePassword } from "../testing/fakes";
import { accountApi, AccountError, accountErrorMessage } from "./account-api";

function fakeFetch(status: number, body: unknown) {
  return vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(
    async () =>
      new Response(body === undefined ? null : JSON.stringify(body), {
        status,
        headers: { "Content-Type": "application/json" },
      }),
  );
}

describe("accountApi", () => {
  it("sends each own-account call with the agreed verb, path and body", async () => {
    const fetch = fakeFetch(200, { sessions: [], scopes: [] });
    const api = accountApi({
      env: "dev",
      apiBase: "/api",
      fetch,
      csrf: () => "c1",
    });
    // (memberships: an empty list asks the cockpit for no names)
    const [current, proposed] = [fakePassword(), fakePassword()];
    const [oldCode, newCode] = [fakeOneTimeCode(), fakeOneTimeCode()];
    await api.updateName("Ana");
    await api.changePassword(current, proposed);
    await api.beginAuthenticator({ password: current, code: oldCode });
    await api.verifyAuthenticator(newCode);
    await api.sessions();
    await api.endSession("s/1");
    await api.signOutEverywhere();
    await api.memberships();
    expect(
      fetch.mock.calls.map(([url, init]) => [init?.method, url, init?.body]),
    ).toEqual([
      ["PUT", "/api/v1/me", JSON.stringify({ name: "Ana" })],
      [
        "POST",
        "/api/v1/me/change-password",
        JSON.stringify({ current, proposed }),
      ],
      [
        "POST",
        "/api/v1/me/authenticator/begin",
        JSON.stringify({ password: current, code: oldCode }),
      ],
      [
        "POST",
        "/api/v1/me/authenticator/verify",
        JSON.stringify({ code: newCode }),
      ],
      ["GET", "/api/v1/me/sessions", undefined],
      ["DELETE", "/api/v1/me/sessions/s%2F1", undefined],
      ["POST", "/api/v1/me/sign-out-everywhere", undefined],
      ["GET", "/api/v1/me/memberships", undefined],
    ]);
  });

  it("names each membership from the cockpit's scope list, once per org, and says when it cannot", async () => {
    const answers: Record<string, unknown> = {
      "/v1/me/memberships": {
        scopes: [
          {
            scope: "org:acme",
            kind: "org",
            org: "acme",
            app_ns: null,
            role_name: "admin",
          },
          {
            scope: "app:acme:pharma_qr",
            kind: "app",
            org: "acme",
            app_ns: "pharma_qr",
            role_name: "member",
          },
          {
            scope: "app:acme:gone",
            kind: "app",
            org: "acme",
            app_ns: "gone",
            role_name: "viewer",
          },
        ],
      },
      "/v1/scopes?org=acme&env=dev": {
        scopes: [
          { scope: "org:acme", kind: "org", label: "Acme" },
          {
            scope: "app:acme:pharma_qr",
            kind: "app",
            label: "Pharma QR",
            app_name: "pharma-qr",
          },
        ],
      },
    };
    const fetch = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(
      async (url) =>
        new Response(JSON.stringify(answers[url]), { status: 200 }),
    );
    const list = await accountApi({
      env: "dev",
      apiBase: "",
      fetch,
    }).memberships();
    expect(list.map((m) => m.label)).toEqual(["Acme", "Pharma QR", null]);
    expect(fetch).toHaveBeenCalledTimes(2);
    // the person's own route takes no env; the cockpit's name lookup does
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([
      "/v1/me/memberships",
      "/v1/scopes?org=acme&env=dev",
    ]);
  });

  it("names the platform membership without a scope lookup (never an empty org)", async () => {
    const answers: Record<string, unknown> = {
      "/v1/me/memberships": {
        scopes: [
          {
            scope: "platform",
            kind: "platform",
            org: null,
            app_ns: null,
            role_name: "owner",
          },
        ],
      },
    };
    const fetch = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(
      async (url) =>
        new Response(JSON.stringify(answers[url] ?? { error: "no" }), {
          status: answers[url] ? 200 : 422,
        }),
    );
    const list = await accountApi({
      env: "dev",
      apiBase: "",
      fetch,
    }).memberships();
    expect(list.map((m) => m.label)).toEqual(["Platform"]);
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([
      "/v1/me/memberships",
    ]);
  });

  it("refuses to build without a known env, by name", () => {
    expect(() =>
      accountApi({ env: undefined as unknown as "dev", apiBase: "" }),
    ).toThrow(/needs env "dev" or "prod"/);
  });

  it("refuses a write with no CSRF value and sends nothing", async () => {
    const fetch = fakeFetch(200, {});
    const api = accountApi({
      env: "dev",
      apiBase: "",
      fetch,
      csrf: () => null,
    });
    await expect(api.signOutEverywhere()).rejects.toMatchObject({
      code: "csrf_missing",
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("passes a contract code through and names any other", async () => {
    const wrong = accountApi({
      env: "dev",
      apiBase: "",
      fetch: fakeFetch(400, { code: "wrong_password" }),
      csrf: () => "c1",
    });
    await expect(
      wrong.changePassword(fakePassword(), fakePassword()),
    ).rejects.toMatchObject({
      code: "wrong_password",
    });
    const odd = accountApi({
      env: "dev",
      apiBase: "",
      fetch: fakeFetch(500, { code: "x9" }),
    });
    const error = await odd.profile().catch((e: unknown) => e);
    expect(error).toMatchObject({ raw: "x9" });
    expect(accountErrorMessage(error)).toBe(UNEXPECTED_ANSWER_MESSAGE);
  });

  it("knows the cockpit's 503 membership_unavailable on the names read, never 'does not know'", async () => {
    const fetch = vi.fn(async (url: string) =>
      url === "/v1/me/memberships"
        ? new Response(
            JSON.stringify({
              scopes: [
                {
                  scope: "org:acme",
                  kind: "org",
                  org: "acme",
                  app_ns: null,
                  role_name: "admin",
                },
              ],
            }),
            { status: 200 },
          )
        : new Response(
            JSON.stringify({ code: "membership_unavailable", error: "down" }),
            { status: 503 },
          ),
    );
    const error = await accountApi({ env: "dev", apiBase: "", fetch })
      .memberships()
      .catch((e: unknown) => e);
    expect(error).toMatchObject({
      code: "membership_unavailable",
      status: 503,
      raw: null,
    });
    expect(accountErrorMessage(error)).toBe(
      "This is not available right now. Try again in a few minutes.",
    );
  });

  it("has a sentence for every code", () => {
    for (const code of [
      "reauth",
      "forbidden",
      "wrong_password",
      "invalid_password",
      "code_mismatch",
      "invalid_value",
      "rate_limited",
      "unavailable",
      "person_session_required",
      "not_supported",
      "session_not_found",
      "network",
      "csrf_missing",
    ] as const)
      expect(accountErrorMessage(new AccountError(code))).toMatch(/\.$/);
  });
});

describe("the password rule", () => {
  const policy = {
    minLength: 12,
    requireUpper: true,
    requireLower: true,
    requireDigit: true,
    requireSymbol: false,
  };

  it("says the rule in words, or says the server checks it", () => {
    expect(passwordRuleText(policy)).toBe(
      "Use at least 12 characters, an upper-case letter, a lower-case letter, a number.",
    );
    expect(passwordRuleText(null)).toContain("organisation's rules");
  });

  it("names what a password misses, and nothing for an unknown rule", () => {
    expect(passwordRuleProblems(policy, "a".repeat(5))).toEqual([
      "at least 12 characters",
      "an upper-case letter",
      "a number",
    ]);
    expect(passwordRuleProblems(policy, fakePassword())).toEqual([]);
    expect(passwordRuleProblems(null, "x")).toEqual([]);
  });
});
