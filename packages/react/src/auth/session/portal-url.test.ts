/**
 * The org portal: the door's `portal_address` from the cockpit's resolver (custom-domain design
 * §9). Without a door: the build's pinned portalOrgHost, else the fallback portal. The host's
 * labels are never counted.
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
  stubSessionEnv("VITE_PORTAL_ORG_HOST", "");
});

afterEach(() => {
  vi.unstubAllGlobals();
  resetSessionEnv();
});

async function loadAt(hostname: string) {
  vi.stubGlobal("window", {
    location: { hostname, host: hostname, origin: `https://${hostname}` },
  });
  vi.resetModules();
  await configureFreshSession();
  const doors = await import("./doors");
  const portal = await import("./portal-url");
  await doors.loadDoor();
  return portal;
}

describe("resolvePortalUrl", () => {
  it("is the door's portal address on a custom host", async () => {
    reply = () =>
      json({
        org: "ajna",
        app: "myapp",
        env: "dev",
        address: "https://app.customer.example",
        portal_address: "https://ajna.platform.example.test",
      });
    const p = await loadAt("app.customer.example");
    expect(p.resolvePortalUrl()).toBe("https://ajna.platform.example.test");
    expect(p.portalSignOutUrl("idle")).toBe(
      "https://ajna.platform.example.test/?signed_out=app.customer.example&reason=idle",
    );
  });

  it("without a door it is the fallback portal, never a host derived from labels", async () => {
    reply = () => json({ code: "no_door" }, 404);
    const p = await loadAt("acme.myapp.example.test");
    expect(p.resolvePortalUrl()).toBe("https://portal.example.test");
  });

  it("without a door the build's pinned portalOrgHost wins over the fallback", async () => {
    reply = () => json({ code: "no_door" }, 404);
    stubSessionEnv("VITE_PORTAL_ORG_HOST", "acme.example.test");
    const p = await loadAt("myapp.example.test");
    expect(p.resolvePortalUrl()).toBe("https://acme.example.test");
  });

  it("an unreachable resolver gives the fallback portal (no guess from the host)", async () => {
    reply = () => json({ code: "unavailable" }, 503);
    const p = await loadAt("acme.myapp.example.test");
    expect(p.resolvePortalUrl()).toBe("https://portal.example.test");
  });
});
