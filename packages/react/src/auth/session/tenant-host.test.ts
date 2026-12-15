/**
 * The tenant for `X-Tenant-ID` comes ONLY from the door the cockpit's resolver answered for the
 * page's host (doors.ts), or, in local dev with no cockpit URL, from `<tenant>.<app>.localhost`.
 * The host's shape is never read: a custom host (`app.customer.example`) names its org,
 * and a 4-label host the resolver does not know names none.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  configureFreshSession,
  resetSessionEnv,
  stubSessionEnv,
} from "./testing/env";

const COCKPIT = "https://cockpit-api.example.test";
let reply: () => Response;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

function stubPage(hostname: string) {
  vi.stubGlobal("window", {
    location: { hostname, origin: `https://${hostname}` },
  });
}

beforeEach(() => {
  const m = new Map<string, string>();
  vi.stubGlobal("sessionStorage", {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, String(v)),
    removeItem: (k: string) => void m.delete(k),
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => reply()),
  );
  stubSessionEnv("VITE_COCKPIT_API_URL", COCKPIT);
});

afterEach(() => {
  vi.unstubAllGlobals();
  resetSessionEnv();
});

async function loadAt(hostname: string) {
  stubPage(hostname);
  vi.resetModules();
  await configureFreshSession();
  const doors = await import("./doors");
  const tenantHost = await import("./tenant-host");
  await doors.loadDoor();
  return tenantHost;
}

const answer = (org: string, host: string) => ({
  org,
  app: "myapp",
  env: "dev",
  address: `https://${host}`,
  portal_address: `https://${org}.platform.example.test`,
});

describe("currentTenantSlug", () => {
  it("is the resolver's org on a custom host", async () => {
    reply = () => json(answer("ajna", "app.customer.example"));
    const t = await loadAt("app.customer.example");
    expect(t.currentTenantSlug()).toBe("ajna");
  });

  it("is the resolver's org on a platform door, hyphens kept", async () => {
    reply = () =>
      json(answer("acme-east", "acme-east.myapp.platform.example.test"));
    const t = await loadAt("acme-east.myapp.platform.example.test");
    expect(t.currentTenantSlug()).toBe("acme-east");
  });

  it("is empty when the resolver knows no door (the bare app host, an unknown 4-label host)", async () => {
    reply = () => json({ code: "no_door" }, 404);
    for (const host of [
      "myapp.platform.example.test",
      "evil.myapp.platform.example.test",
    ]) {
      const t = await loadAt(host);
      expect(t.currentTenantSlug()).toBe("");
    }
  });

  it("is empty when the resolver is unavailable (fail closed)", async () => {
    reply = () => json({ code: "unavailable" }, 503);
    const t = await loadAt("acme.myapp.platform.example.test");
    expect(t.currentTenantSlug()).toBe("");
  });

  it("local dev without a cockpit URL: <tenant>.<app>.localhost names its tenant", async () => {
    stubSessionEnv("VITE_COCKPIT_API_URL", "");
    const t = await loadAt("acme.myapp.localhost");
    expect(t.currentTenantSlug()).toBe("acme");
  });

  it("without a cockpit URL a host that is not .localhost has no tenant", async () => {
    stubSessionEnv("VITE_COCKPIT_API_URL", "");
    for (const host of ["acme.myapp.example.test", "app.customer.example"]) {
      const t = await loadAt(host);
      expect(t.currentTenantSlug()).toBe("");
    }
  });
});

describe("the host-shape helpers are gone", () => {
  it.each([
    "classifyHost",
    "bareAppHost",
    "tenantFromHost",
    "defaultTenantDoorUrl",
    "currentDefaultTenantDoorUrl",
  ])("%s is not exported", async (name) => {
    const t = (await loadAt("acme.myapp.platform.example.test")) as Record<
      string,
      unknown
    >;
    expect(t[name]).toBeUndefined();
  });
});
