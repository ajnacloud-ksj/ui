import { describe, expect, it, vi } from "vitest";

// The session module is mocked as a whole: a spy on an ES module namespace may not intercept.
const session = vi.hoisted(() => ({ calls: 0, result: "refused" as string }));
vi.mock("../session/bff-signin", () => ({
  refreshUnlessIdle: async () => {
    session.calls += 1;
    return session.result;
  },
}));

import { domainsApi, DomainsError, readRows } from "./domains-api";

const ROW = {
  id: "dom_1",
  domain: "app.example.com",
  domain_unicode: "app.example.com",
  kind: "app",
  shape: "exact",
  status: "waiting_dns",
  status_code: "",
  dns_mode: "external",
  records: [
    {
      type: "CNAME",
      name: "_x.app.example.com",
      value: "_y.acm-validations.aws",
      purpose: "validation",
    },
    {
      type: "CNAME",
      name: "app.example.com",
      value: "d1.cloudfront.net",
      purpose: "routing",
    },
  ],
  requested_role: "app_admin",
  requested_at: "2026-12-17T10:00:00Z",
  approved_at: "",
  active_at: "",
  checked_at: "",
};

function answer(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function client(
  fetchImpl: (url: string, init?: RequestInit) => Promise<Response>,
  csrf = "c1",
) {
  return domainsApi({
    apiBase: "/api",
    tenant: "ajna",
    fetch: fetchImpl,
    csrf: () => csrf,
  });
}

describe("domainsApi", () => {
  it("lists the app's rows with the tenant header and no CSRF on the read", async () => {
    const fetchImpl = vi.fn(async () => answer(200, { domains: [ROW] }));
    const rows = await client(fetchImpl).list();
    expect(rows).toEqual([ROW]);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe("/api/v1/domain-requests");
    const headers = new Headers(init.headers);
    expect(headers.get("X-Tenant-ID")).toBe("ajna");
    expect(headers.get("X-Ajna-CSRF")).toBeNull();
    expect(init.method).toBe("GET");
  });

  it("asks for a name with only the domain, the CSRF echo and the tenant", async () => {
    const fetchImpl = vi.fn(async () =>
      answer(201, { ...ROW, status: "requested", records: [] }),
    );
    const row = await client(fetchImpl).request("  app.example.com ");
    expect(row.status).toBe("requested");
    const [, init] = fetchImpl.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({
      domain: "app.example.com",
    });
    const headers = new Headers(init.headers);
    expect(headers.get("X-Ajna-CSRF")).toBe("c1");
    expect(headers.get("X-Tenant-ID")).toBe("ajna");
  });

  it("never sends a write without its CSRF value", async () => {
    const fetchImpl = vi.fn();
    await expect(
      client(fetchImpl, "").request("app.example.com"),
    ).rejects.toMatchObject({
      code: "csrf_missing",
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("needs a tenant", () => {
    expect(() => domainsApi({ apiBase: "/api", tenant: " " })).toThrow(
      DomainsError,
    );
  });

  it("passes a contract code through by name", async () => {
    const fetchImpl = vi.fn(async () =>
      answer(409, { code: "domain_not_available", error: "no" }),
    );
    await expect(
      client(fetchImpl).request("taken.example.com"),
    ).rejects.toMatchObject({
      code: "domain_not_available",
      status: 409,
    });
  });

  it("refuses an answer outside the contract", () => {
    const raw = (body: unknown) => {
      try {
        readRows(body);
      } catch (e) {
        return e instanceof DomainsError ? `${e.code}: ${e.raw}` : String(e);
      }
      return "accepted";
    };
    expect(raw({ domains: [{ ...ROW, status: "flying" }] })).toMatch(
      /^unexpected: an unknown status/,
    );
    expect(raw({ domains: [{ ...ROW, records: [{ type: "A" }] }] })).toMatch(
      /^unexpected: records/,
    );
    expect(raw({})).toBe("unexpected: no domains list");
  });

  it("keeps no field outside the public view", () => {
    const [row] = readRows({
      domains: [{ ...ROW, cert_arn: "arn:x", requested_by: "sub-1" }],
    });
    expect(row).not.toHaveProperty("cert_arn");
    expect(row).not.toHaveProperty("requested_by");
  });

  it("never puts the server's raw code into the sentence a person reads", async () => {
    const { domainsErrorMessage, domainsErrorReference } =
      await import("./domain-status");
    const odd = new DomainsError("unexpected", 500, "SOME_INTERNAL_CODE");
    expect(domainsErrorMessage(odd)).not.toMatch(/SOME_INTERNAL_CODE/);
    expect(domainsErrorReference(odd)).toBe("SOME_INTERNAL_CODE");
  });

  it("names no private source file or design section in the package source", async () => {
    const { readdirSync, readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const dir = join(process.cwd(), "src", "auth", "domains");
    for (const file of readdirSync(dir)) {
      if (file.endsWith(".test.ts") || file.endsWith(".test.tsx")) continue;
      const text = readFileSync(join(dir, file), "utf8");
      expect(text, file).not.toMatch(
        /\.py\b|\/handlers\/|§|_public_view|_records\b/,
      );
    }
  });
});

describe("domainsApi: an expired session is renewed once", () => {
  it("uses the injected refresh, then replays the read", async () => {
    const refresh = vi.fn(async () => "refreshed" as const);
    const responses = [
      answer(401, { code: "person_session_required" }),
      answer(200, { domains: [ROW] }),
    ];
    const fetchImpl = vi.fn(async () => responses.shift() as Response);
    const api = domainsApi({
      apiBase: "/api",
      tenant: "acme",
      fetch: fetchImpl,
      refresh,
    });
    await expect(api.list()).resolves.toEqual([ROW]);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("refreshes with the session module's idle-aware refresh by default", async () => {
    session.result = "refused";
    const fetchImpl = vi.fn(async () =>
      answer(401, { code: "person_session_required" }),
    );
    const api = domainsApi({
      apiBase: "/api",
      tenant: "acme",
      fetch: fetchImpl,
    });
    await expect(api.list()).rejects.toMatchObject({
      code: "person_session_required",
      refresh: "refused",
    });
    expect(session.calls).toBe(1);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});
