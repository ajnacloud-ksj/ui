import { describe, expect, it, vi } from "vitest";

import {
  ConfigError,
  type ConfigPins,
  fetchAuthConfig,
  httpStepsClient,
  parseAuthConfig,
  safeNextPath,
} from "./http";

const POOL = "ap-south-1_TESTPOOL0";
const COLLECTOR_URL =
  "https://amazon-cognito-assets.ap-south-1.amazoncognito.com/amazon-cognito-advanced-security-data.min.js";
const PINS: ConfigPins = {
  logoHosts: ["static.example.test"],
  doorZone: "example.test",
};

/** The SDK's A1 shape (ajna-cloud-sdk signin_host.config): no provider field. */
const GOOD = {
  flows: { forgot_password: true, sign_up: false, federation: [] },
  mfa: { mode: "ON", types: ["TOTP"] },
  password_policy: {
    min_length: 12,
    require_upper: true,
    require_lower: true,
    require_digit: true,
    require_symbol: false,
  },
  branding: {
    display_name: "Acme",
    logo_url: "https://static.example.test/brand/acme.png",
    primary_color: "#1A73E8",
    org_slug: "acme",
    app: { name: "plant-manager", display_name: "Plant Manager" },
  },
  collector: null,
  bundle_version: "2026.11.29-1",
};

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const withBranding = (patch: Record<string, unknown>) => ({
  ...GOOD,
  branding: { ...GOOD.branding, ...patch },
});

describe("parseAuthConfig (A1, provider-neutral)", () => {
  it("accepts the SDK shape and keeps what the page needs", () => {
    const c = parseAuthConfig(GOOD, PINS);
    expect(c).toMatchObject({
      forgotPassword: true,
      mfaMode: "ON",
      orgSlug: "acme",
      doorZone: "example.test",
      apiBase: "",
      passwordPolicy: {
        minLength: 12,
        requireUpper: true,
        requireSymbol: false,
      },
      branding: {
        displayName: "Acme",
        appDisplayName: "Plant Manager",
        primaryColor: "#1a73e8",
      },
      collector: null,
    });
    expect(c).not.toHaveProperty("poolId");
    expect(c).not.toHaveProperty("clientId");
  });

  it("needs no pin for a provider: an empty pin set still parses (Keycloak, no collector)", () => {
    // An unpinned logo is dropped, not a failed page (LOGO_HOST_NOT_PINNED).
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(
      parseAuthConfig(GOOD, { logoHosts: [], doorZone: null }).branding.logoUrl,
    ).toBeNull();
    warn.mockRestore();
    expect(
      parseAuthConfig(withBranding({ logo_url: null }), {
        logoHosts: [],
        doorZone: null,
      }).branding.logoUrl,
    ).toBeNull();
  });

  it("accepts a page with no org context (null or missing, review L8)", () => {
    expect(
      parseAuthConfig(withBranding({ org_slug: null }), PINS).orgSlug,
    ).toBeNull();
    const noOrg = Object.fromEntries(
      Object.entries(GOOD.branding).filter(([key]) => key !== "org_slug"),
    );
    expect(
      parseAuthConfig({ ...GOOD, branding: noOrg }, PINS).orgSlug,
    ).toBeNull();
  });

  it("shows no rule when the backend cannot read the MFA mode or the password rules", () => {
    const c = parseAuthConfig(
      { ...GOOD, mfa: null, password_policy: null },
      PINS,
    );
    expect(c.mfaMode).toBeNull();
    expect(c.passwordPolicy).toBeNull();
  });

  it.each([
    [{ mfa: { mode: "SOMETIMES" } }, "mfa.mode"],
    [{ password_policy: { min_length: 3 } }, "min_length"],
    [{ password_policy: "strong" }, "password_policy"],
    [withBranding({ org_slug: "Not A Slug" }), "org_slug"],
    [withBranding({ primary_color: "red" }), "primary_color"],
  ])("refuses %j", (patch, what) => {
    expect(() => parseAuthConfig({ ...GOOD, ...patch }, PINS)).toThrow(what);
  });

  it("keeps the display name as plain text, cut to 40 characters", () => {
    const c = parseAuthConfig(
      withBranding({ display_name: "<b>" + "x".repeat(60) }),
      PINS,
    );
    expect(c.branding.displayName).toHaveLength(40);
    expect(c.branding.displayName.startsWith("<b>")).toBe(true);
  });
});

describe("the provider risk script (Cognito threat protection only)", () => {
  const withCollector = (collector: unknown) => ({ ...GOOD, collector });
  const pinned: ConfigPins = { ...PINS, collectorPoolIds: [POOL] };

  it("accepts only a pinned pool and the provider's own script for its region", () => {
    const c = parseAuthConfig(
      withCollector({ url: COLLECTOR_URL, pool_id: POOL, client_id: "abc123" }),
      pinned,
    );
    expect(c.collector).toEqual({
      url: COLLECTOR_URL,
      poolId: POOL,
      clientId: "abc123",
    });
  });

  it("refuses a collector for a pool that is not pinned", () => {
    expect(() =>
      parseAuthConfig(
        withCollector({
          url: COLLECTOR_URL,
          pool_id: POOL,
          client_id: "abc123",
        }),
        PINS,
      ),
    ).toThrow("not pinned");
  });

  it.each([
    "https://evil.example/collector.js",
    COLLECTOR_URL.replace("ap-south-1", "us-east-1"),
  ])("refuses another script %s", (url) => {
    expect(() =>
      parseAuthConfig(
        withCollector({ url, pool_id: POOL, client_id: "abc123" }),
        pinned,
      ),
    ).toThrow("collector.url");
  });
});

describe("fetchAuthConfig", () => {
  it("reads GET /v1/auth/config same-origin, uncached, without following a redirect", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(json(200, GOOD));
    await fetchAuthConfig({ ...PINS, apiBase: "/api" }, fetchImpl);
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/v1/auth/config");
    expect(init).toMatchObject({
      credentials: "same-origin",
      cache: "no-store",
      redirect: "error",
    });
  });

  it("refuses an answer that is not JSON as a ConfigError", async () => {
    const html = new Response("<html>gateway</html>", { status: 200 });
    await expect(
      fetchAuthConfig(PINS, vi.fn().mockResolvedValue(html)),
    ).rejects.toThrow(ConfigError);
  });

  it("refuses a non-200 answer and an unreachable backend", async () => {
    await expect(
      fetchAuthConfig(PINS, vi.fn().mockResolvedValue(json(503, {}))),
    ).rejects.toThrow("HTTP 503");
    await expect(
      fetchAuthConfig(PINS, vi.fn().mockRejectedValue(new TypeError("x"))),
    ).rejects.toThrow("unreachable");
  });
});

describe("safeNextPath (review H1)", () => {
  it.each([
    "/\t/evil.example",
    "/\n/evil.example",
    "/\r/evil.example",
    "/\\evil.example",
    "/x\\y",
    "https://evil.example/",
    "//evil.example",
    "/.//evil.example",
    "/a/..//evil.example",
    "/%2e//evil.example",
    "/%2E%2E//evil.example",
    "/a/./b",
    "/a/../b",
    "",
  ])("refuses %j", (value) => {
    expect(safeNextPath(value)).toBeNull();
  });

  it("keeps a real path, query and hash unchanged", () => {
    expect(safeNextPath("/v1/oidc/authorize/continue?request=r1#x")).toBe(
      "/v1/oidc/authorize/continue?request=r1#x",
    );
  });
});

describe("httpStepsClient (POST /v1/auth/signin/*)", () => {
  it("POSTs JSON same-origin, uncached, never following a redirect", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(json(200, { step: "totp" }));
    const client = httpStepsClient(
      { doorZone: null, apiBase: "/api" },
      fetchImpl,
    );
    const reply = await client.post("password", {
      username: "a@b.c",
      password: "pw",
    });
    expect(reply).toEqual({ ok: true, body: { step: "totp" } });
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/v1/auth/signin/password");
    expect(init).toMatchObject({
      method: "POST",
      credentials: "same-origin",
      redirect: "error",
      cache: "no-store",
    });
    expect((init.headers as Record<string, string>)["Content-Type"]).toBe(
      "application/json",
    );
    expect(JSON.parse(String(init.body))).toEqual({
      username: "a@b.c",
      password: "pw",
    });
  });

  it("reduces a refusal to its code, never free text", async () => {
    const client = httpStepsClient(
      { doorZone: null },
      vi
        .fn()
        .mockResolvedValue(
          json(401, { code: "invalid_credentials", message: "anything" }),
        ),
    );
    expect(await client.post("password", {})).toEqual({
      ok: false,
      status: 401,
      code: "invalid_credentials",
      orgs: [],
    });
    const odd = httpStepsClient(
      { doorZone: null },
      vi.fn().mockResolvedValue(json(400, { code: "<script>" })),
    );
    expect(await odd.post("totp", {})).toMatchObject({ code: "unavailable" });
  });

  it("asks for a reload on a CSRF refusal: csrf_failed, or a 403 with no step code (the cookie layer)", async () => {
    const answer = (status: number, body: unknown) =>
      httpStepsClient(
        { doorZone: null },
        vi.fn().mockResolvedValue(json(status, body)),
      );
    expect(
      await answer(403, { code: "csrf_failed", message: "x" }).post(
        "password",
        {},
      ),
    ).toMatchObject({ ok: false, status: 403, code: "reload" });
    expect(
      await answer(403, {
        error: "forbidden",
        reason: "missing or wrong CSRF token",
      }).post("password", {}),
    ).toMatchObject({ ok: false, status: 403, code: "reload" });
    // a 403 that carries a step code keeps it
    expect(
      await answer(403, { code: "not_org_member", orgs: [] }).post(
        "password",
        {},
      ),
    ).toMatchObject({ code: "not_org_member" });
    expect(
      await answer(403, { code: "MEMBERSHIP_SUSPENDED" }).post("password", {}),
    ).toMatchObject({ code: "MEMBERSHIP_SUSPENDED" });
    // a host refusal without its own code (the SDK's default) is its own code, not a reload
    expect(
      await answer(403, { code: "forbidden", message: "x" }).post(
        "password",
        {},
      ),
    ).toMatchObject({ code: "forbidden" });
    // the session route's token_invalid starts the sign-in again
    expect(
      await answer(401, { code: "token_invalid" }).post("password", {}),
    ).toMatchObject({ code: "session_expired" });
  });

  it("maps a 429 without a code to rate_limited, and a network failure to unavailable", async () => {
    const limited = httpStepsClient(
      { doorZone: null },
      vi.fn().mockResolvedValue(new Response("", { status: 429 })),
    );
    expect(await limited.post("password", {})).toMatchObject({
      code: "rate_limited",
    });
    const down = httpStepsClient(
      { doorZone: null },
      vi.fn().mockRejectedValue(new TypeError("offline")),
    );
    expect(await down.post("password", {})).toEqual({
      ok: false,
      status: 0,
      code: "unavailable",
      orgs: [],
    });
  });

  it("keeps only org doors on the pinned zone, https and without userinfo", async () => {
    const orgs = [
      {
        slug: "acme",
        display_name: "Acme",
        door: "https://acme.example.test/",
      },
      {
        slug: "evil",
        display_name: "Evil",
        door: "https://example.test.evil.example/",
      },
      { slug: "http", display_name: "Http", door: "http://http.example.test/" },
      {
        slug: "user",
        display_name: "User",
        door: "https://u:p@user.example.test/",
      },
      { slug: "Bad Slug", display_name: "X", door: "https://x.example.test/" },
    ];
    const client = httpStepsClient(
      { doorZone: "example.test" },
      vi.fn().mockResolvedValue(json(403, { code: "not_org_member", orgs })),
    );
    const reply = await client.post("password", {});
    expect(reply).toMatchObject({ ok: false, code: "not_org_member" });
    expect(reply.ok ? [] : reply.orgs.map((o) => o.slug)).toEqual(["acme"]);
  });

  it("drops every org door when no door zone is pinned", async () => {
    const client = httpStepsClient(
      { doorZone: null },
      vi.fn().mockResolvedValue(
        json(403, {
          code: "not_org_member",
          orgs: [
            {
              slug: "acme",
              display_name: "Acme",
              door: "https://acme.example.test/",
            },
          ],
        }),
      ),
    );
    const reply = await client.post("password", {});
    expect(reply.ok ? null : reply.orgs).toEqual([]);
  });

  it.each([
    "https://evil.example",
    "//evil.example",
    "/api/",
    "api",
    "/a/../b",
    "/a?x",
  ])("refuses a bad apiBase %j when it is built", (apiBase) => {
    expect(() =>
      httpStepsClient({ doorZone: null, apiBase }, vi.fn()),
    ).toThrow();
  });

  it("accepts the root and a plain path", () => {
    expect(() => httpStepsClient({ doorZone: null }, vi.fn())).not.toThrow();
    expect(() =>
      httpStepsClient({ doorZone: null, apiBase: "/api" }, vi.fn()),
    ).not.toThrow();
  });
});

describe("a logo on a host that is not pinned (LOGO_HOST_NOT_PINNED)", () => {
  const warned = () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    return warn;
  };

  it("drops the logo, logs ONE named line with the host only, and keeps the rest of the config", () => {
    const warn = warned();
    const c = parseAuthConfig(
      withBranding({
        logo_url: "https://evil.example/brand/x.png?token=abc#frag",
      }),
      PINS,
    );
    expect(c.branding.logoUrl).toBeNull();
    expect(c.orgSlug).toBe(GOOD.branding.org_slug);
    expect(c.branding.primaryColor).toBe("#1a73e8");
    expect(c.mfaMode).toBe("ON");
    expect(warn).toHaveBeenCalledTimes(1);
    const line = String(warn.mock.calls[0][0]);
    expect(line).toContain("LOGO_HOST_NOT_PINNED");
    expect(line).toContain("evil.example");
    expect(line).not.toContain("/brand/");
    expect(line).not.toContain("token");
    expect(line).not.toContain("frag");
    warn.mockRestore();
  });

  it.each([
    ["not a URL", "not a url"],
    ["http, not https", "http://static.example.test/a.png"],
    ["userinfo", "https://user:pw@static.example.test/a.png"],
    ["not a string", 42],
  ])(
    "drops a malformed logo URL (%s) the same way, without echoing it",
    (_label, value) => {
      const warn = warned();
      const c = parseAuthConfig(withBranding({ logo_url: value }), PINS);
      expect(c.branding.logoUrl).toBeNull();
      expect(warn).toHaveBeenCalledTimes(1);
      const line = String(warn.mock.calls[0][0]);
      expect(line).toContain("LOGO_HOST_NOT_PINNED");
      expect(line).not.toContain("pw");
      expect(line).not.toContain("/a.png");
      warn.mockRestore();
    },
  );

  // The one logo rule (shared/logo-url.ts). The address parser accepts each of these on the
  // pinned host; the rule refuses them by their written form.
  it.each([
    ["no slashes after the scheme", "https:static.example.test/a.png"],
    ["one slash after the scheme", "https:/static.example.test/a.png"],
    ["three slashes after the scheme", "https:///static.example.test/a.png"],
    ["backslashes for the slashes", "https:\\\\static.example.test\\a.png"],
    ["an empty userinfo", "https://@static.example.test/a.png"],
    ["a space before the address", " https://static.example.test/a.png"],
    ["a line break in the host", "https://static.exa\nmple.test/a.png"],
    ["a space in the path", "https://static.example.test/a b.png"],
    [
      "more than 2,048 characters",
      "https://static.example.test/".padEnd(2049, "a"),
    ],
  ])("drops a logo on the pinned host written with %s", (_label, value) => {
    const warn = warned();
    const c = parseAuthConfig(withBranding({ logo_url: value }), PINS);
    expect(c.branding.logoUrl).toBeNull();
    expect(warn).toHaveBeenCalledTimes(1);
    const line = String(warn.mock.calls[0][0]);
    expect(line).toContain("LOGO_HOST_NOT_PINNED");
    expect(line).not.toContain("a.png");
    warn.mockRestore();
  });

  it("drops a logo on the page's own host, also when that host is pinned", () => {
    const warn = warned();
    const own = window.location.hostname;
    const c = parseAuthConfig(
      withBranding({ logo_url: `https://${own}/brand/a.png` }),
      { ...PINS, logoHosts: [own] },
    );
    expect(c.branding.logoUrl).toBeNull();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain("LOGO_HOST_NOT_PINNED");
    warn.mockRestore();
  });

  it("keeps a logo on a pinned host, with no warning", () => {
    const warn = warned();
    const c = parseAuthConfig(GOOD, PINS);
    expect(c.branding.logoUrl).toBe(
      "https://static.example.test/brand/acme.png",
    );
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it("still fails the whole config for every OTHER bad field", () => {
    const warn = warned();
    expect(() =>
      parseAuthConfig(
        withBranding({
          logo_url: "https://evil.example/x.png",
          org_slug: "Not A Slug",
        }),
        PINS,
      ),
    ).toThrow(ConfigError);
    warn.mockRestore();
  });
});
