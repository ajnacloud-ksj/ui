import { QueryClient } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  cachedTenantConfig,
  fetchTenantConfig,
  prefetchTenantConfig,
  TENANT_CONFIG_RECHECK_MS,
  TENANT_CONFIG_RETRIES,
  tenantConfigQuery,
  tenantConfigState,
  tenantConfigUrl,
} from "./tenant-config";

const ACME = { tenant_id: "acme", display_name: "Acme Works" };

function answer(status: number, body?: unknown): typeof fetch {
  return vi.fn(async () =>
    body === undefined
      ? new Response("not json", { status })
      : new Response(JSON.stringify(body), { status }),
  ) as unknown as typeof fetch;
}

beforeEach(() => {
  sessionStorage.clear();
});

describe("tenantConfigUrl", () => {
  it("has exactly one version segment for either form of the API base", () => {
    const expected = "/api/v1/public/tenant/acme/config";
    expect(tenantConfigUrl("/api/v1", "acme")).toBe(expected);
    expect(tenantConfigUrl("/api/v1/", "acme")).toBe(expected);
    expect(tenantConfigUrl("/api", "acme")).toBe(expected);
  });

  it.each([
    ["a parent path", ".."],
    ["a current path", "."],
    ["a path", "a/b"],
    ["an absolute address", "https://other.example.test/x"],
    ["an encoded path", "a%2Fb"],
    ["upper case", "Acme"],
    ["a space", "acme works"],
    ["an empty slug", ""],
  ])("refuses %s as the tenant", (_name, slug) => {
    expect(() => tenantConfigUrl("/api", slug)).toThrow(
      "tenant config: not a tenant slug",
    );
  });
});

describe("a tenant that is not a slug sends no request", () => {
  it("fetchTenantConfig rejects before the fetch", async () => {
    const fetchImpl = answer(200, ACME);
    await expect(fetchTenantConfig("/api", "../x", fetchImpl)).rejects.toThrow(
      "not a tenant slug",
    );
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe("fetchTenantConfig", () => {
  it("a good answer is the config, kept for this tab", async () => {
    const fetchImpl = answer(200, ACME);
    await expect(fetchTenantConfig("/api", "acme", fetchImpl)).resolves.toEqual(
      ACME,
    );
    expect(fetchImpl).toHaveBeenCalledWith("/api/v1/public/tenant/acme/config");
    expect(cachedTenantConfig("acme")).toEqual(ACME);
  });

  it("reads the config from a data envelope", async () => {
    await expect(
      fetchTenantConfig("/api", "acme", answer(200, { data: ACME })),
    ).resolves.toEqual(ACME);
  });

  it("a 404 is an answer: null, and the tab's copy is removed", async () => {
    await fetchTenantConfig("/api", "acme", answer(200, ACME));
    await expect(
      fetchTenantConfig("/api", "acme", answer(404, { status: "unknown" })),
    ).resolves.toBeNull();
    expect(cachedTenantConfig("acme")).toBeNull();
  });

  it.each([
    ["a 500", answer(500, { error: "x" })],
    ["a 403", answer(403, {})],
    ["an answer that is not JSON", answer(200)],
    ["an answer with no tenant_id", answer(200, { display_name: "Acme" })],
    [
      "no answer",
      vi.fn(async () => {
        throw new TypeError("network");
      }) as unknown as typeof fetch,
    ],
  ])("%s is a failure, never 'no config'", async (_name, fetchImpl) => {
    await fetchTenantConfig("/api", "acme", answer(200, ACME));
    await expect(
      fetchTenantConfig("/api", "acme", fetchImpl),
    ).rejects.toThrow();
    // A failed read keeps the tab's copy of this organisation's config.
    expect(cachedTenantConfig("acme")).toEqual(ACME);
  });
});

describe("cachedTenantConfig", () => {
  it("is null for no copy, an unreadable copy and a copy that is not a config", () => {
    expect(cachedTenantConfig("acme")).toBeNull();
    sessionStorage.setItem("__tc_acme", "__missing__");
    expect(cachedTenantConfig("acme")).toBeNull();
    sessionStorage.setItem("__tc_acme", JSON.stringify({ display_name: "A" }));
    expect(cachedTenantConfig("acme")).toBeNull();
    expect(cachedTenantConfig("")).toBeNull();
  });
});

describe("tenantConfigQuery", () => {
  it("reads only with a tenant, and tries a failed read again", () => {
    const fetcher = vi.fn(async () => ACME);
    expect(tenantConfigQuery("", fetcher).enabled).toBe(false);
    expect(tenantConfigQuery("acme", fetcher)).toMatchObject({
      queryKey: ["tenant-config", "acme"],
      enabled: true,
      staleTime: TENANT_CONFIG_RECHECK_MS,
      retry: TENANT_CONFIG_RETRIES,
    });
    expect(TENANT_CONFIG_RETRIES).toBe(2);
  });

  it("a 404 (null) is data and is not tried again; a failure is", async () => {
    const client = new QueryClient();
    const none = vi.fn(async () => null);
    await expect(
      client.fetchQuery(tenantConfigQuery("acme", none)),
    ).resolves.toBeNull();
    expect(none).toHaveBeenCalledTimes(1);

    const failing = vi.fn(async () => {
      throw new Error("tenant config 500");
    });
    await expect(
      client.fetchQuery({
        ...tenantConfigQuery("other", failing),
        retryDelay: 0,
      }),
    ).rejects.toThrow("tenant config 500");
    expect(failing).toHaveBeenCalledTimes(1 + TENANT_CONFIG_RETRIES);
  });
});

describe("prefetchTenantConfig", () => {
  it("starts one read that the later readers share, and never throws", async () => {
    const client = new QueryClient();
    const fetcher = vi.fn(async () => ACME);
    prefetchTenantConfig(client, "acme", fetcher);
    await expect(
      client.fetchQuery(tenantConfigQuery("acme", fetcher)),
    ).resolves.toEqual(ACME);
    expect(fetcher).toHaveBeenCalledTimes(1);

    const failing = vi.fn(async () => {
      throw new Error("down");
    });
    expect(() =>
      prefetchTenantConfig(new QueryClient(), "acme", failing),
    ).not.toThrow();
  });

  it("does nothing without a tenant", () => {
    const fetcher = vi.fn(async () => ACME);
    prefetchTenantConfig(new QueryClient(), "", fetcher);
    expect(fetcher).not.toHaveBeenCalled();
  });
});

describe("tenantConfigState", () => {
  const state = (
    tenant: string,
    data: typeof ACME | null | undefined,
    isError: boolean,
    cached: typeof ACME | null,
  ) => tenantConfigState({ tenant, data, isError, cached });
  const OLD = { tenant_id: "acme", display_name: "Old" };

  it("no tenant: ready with no config; the tab's copy is not used", () => {
    expect(state("", undefined, false, ACME)).toEqual({
      status: "ready",
      config: null,
      stale: false,
    });
  });

  it("an answer always wins, a 404 included", () => {
    expect(state("acme", ACME, false, OLD)).toEqual({
      status: "ready",
      config: ACME,
      stale: false,
    });
    expect(state("acme", null, false, OLD)).toEqual({
      status: "ready",
      config: null,
      stale: false,
    });
  });

  it("no answer yet: the tab's copy, else loading", () => {
    expect(state("acme", undefined, false, ACME)).toEqual({
      status: "ready",
      config: ACME,
      stale: false,
    });
    expect(state("acme", undefined, false, null)).toEqual({
      status: "loading",
      config: null,
      stale: false,
    });
  });

  it("a failed read: the tab's copy, marked stale; else the failed state", () => {
    expect(state("acme", undefined, true, ACME)).toEqual({
      status: "ready",
      config: ACME,
      stale: true,
    });
    expect(state("acme", undefined, true, null)).toEqual({
      status: "failed",
      config: null,
      stale: false,
    });
  });
});
