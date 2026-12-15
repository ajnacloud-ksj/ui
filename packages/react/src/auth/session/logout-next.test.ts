/**
 * The logout's `next` (ajna-cloud-sdk 4.10.0): followed only when it is the org portal this page
 * signs out to (https, no userinfo, the same origin as resolvePortalUrl()).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { loadDoor, resetDoorForTests } from "./doors";
import { logoutNextUrl } from "./logout-next";
import { resetSessionEnv, stubSessionEnv } from "./testing/env";

const DOOR_HOST = "acme.myapp.example.test";
const NEXT =
  "https://acme.example.test/api/v1/portal/logout?return_to=https%3A%2F%2Facme.example.test%2F";

beforeEach(() => resetSessionEnv());
afterEach(() => {
  resetDoorForTests();
  vi.unstubAllGlobals();
  resetSessionEnv();
});

/** The page's door, as boot loads it: its portal is the org portal `acme.example.test`. */
async function onDoor(): Promise<void> {
  vi.stubGlobal("window", { location: { hostname: DOOR_HOST } });
  vi.stubGlobal("sessionStorage", {
    getItem: () => null,
    setItem: () => undefined,
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            org: "acme",
            app: "myapp",
            env: "dev",
            address: `https://${DOOR_HOST}`,
            portal_address: "https://acme.example.test",
          }),
          { status: 200 },
        ),
    ),
  );
  stubSessionEnv("VITE_COCKPIT_API_URL", "https://cockpit-api.example.test");
  await loadDoor();
}

describe("logoutNextUrl", () => {
  it("follows the org portal's https sign-out", async () => {
    await onDoor();
    expect(logoutNextUrl({ ok: true, next: NEXT })).toBe(NEXT);
  });

  it("reads next inside the {success, data} envelope", async () => {
    await onDoor();
    expect(
      logoutNextUrl({ success: true, data: { ok: true, next: NEXT } }),
    ).toBe(NEXT);
  });

  it("follows the pinned portal host (portalOrgHost) when the build sets one", () => {
    stubSessionEnv("VITE_PORTAL_ORG_HOST", "org.example.test");
    const next = "https://org.example.test/api/v1/portal/logout";
    expect(logoutNextUrl({ ok: true, next })).toBe(next);
    expect(logoutNextUrl({ ok: true, next: NEXT })).toBeNull();
  });

  it.each([
    ["no next (not platform mode)", { ok: true }],
    ["an empty next", { ok: true, next: "" }],
    ["a non-string next", { ok: true, next: 42 }],
    ["another site", { ok: true, next: "https://evil.example/logout" }],
    [
      "another org of the zone",
      { ok: true, next: "https://other.example.test/logout" },
    ],
    ["the zone apex", { ok: true, next: "https://example.test/logout" }],
    ["the app host", { ok: true, next: "https://myapp.example.test/logout" }],
    [
      "a look-alike zone",
      { ok: true, next: "https://acme.example.test.evil.example/x" },
    ],
    ["a look-alike label", { ok: true, next: "https://xacme.example.test/x" }],
    ["http", { ok: true, next: "http://acme.example.test/logout" }],
    ["a port", { ok: true, next: "https://acme.example.test:8443/logout" }],
    ["userinfo", { ok: true, next: "https://u@acme.example.test/logout" }],
    [
      "userinfo with a secret",
      { ok: true, next: `https://u:${"x"}@acme.example.test/logout` },
    ],
    ["javascript:", { ok: true, next: "javascript:alert(1)" }],
    ["a relative path", { ok: true, next: "/logout" }],
    ["protocol-relative", { ok: true, next: "//acme.example.test/logout" }],
    ["no body", null],
    ["a string body", "ok"],
  ])("keeps the current sign-out for %s", (_, body) => {
    expect(logoutNextUrl(body)).toBeNull();
  });

  it("follows nothing to localhost, even from a local page", () => {
    expect(
      logoutNextUrl({ ok: true, next: "https://localhost/logout" }),
    ).toBeNull();
  });
});
