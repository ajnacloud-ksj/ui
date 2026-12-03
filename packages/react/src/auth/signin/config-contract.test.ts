import { describe, expect, it, vi } from "vitest";

import { authConfigUrl, fetchAuthConfig } from "./http";
import { PENDING_REQUEST } from "./pending-request";

/**
 * CONTRACT with the sign-in host backend (ajna-cloud-sdk `ajna_cloud/handlers/signin_host.py`):
 * `config()` reads the pending sign-in from the query parameter `request`
 * (`_query(event, "request")`) and accepts only `REQUEST_RE = ^req_[A-Za-z0-9_-]{16,128}$`;
 * only then does the answer name the app being signed into (portal-backend #56).
 * 2026-12-03: the page called /v1/auth/config with no `request`, so the two halves never met
 * ("Ajna Cockpit" was never shown). These checks pin the call shape to that expectation.
 */
const BACKEND_PARAM = "request";
const BACKEND_REQUEST_RE = "^req_[A-Za-z0-9_-]{16,128}$";
const PINS = { logoHosts: [], doorZone: "samagra.cloud", apiBase: "/api" };
const ID = "req_" + "A".repeat(43);

describe("the /v1/auth/config call shape (contract with the backend)", () => {
  it("uses the backend's exact pending-request pattern", () => {
    expect(PENDING_REQUEST.source).toBe(BACKEND_REQUEST_RE);
  });

  it("sends the page's pending request id as ?request=", async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new TypeError("stop"));
    await fetchAuthConfig(PINS, fetchImpl, `?${BACKEND_PARAM}=${ID}&x=1`).catch(
      () => undefined,
    );
    const [url] = fetchImpl.mock.calls[0] as [string];
    const parsed = new URL(url, "https://portal.samagra.cloud");
    expect(parsed.pathname).toBe("/api/v1/auth/config");
    expect([...parsed.searchParams.keys()]).toEqual([BACKEND_PARAM]);
    expect(parsed.searchParams.get(BACKEND_PARAM)).toBe(ID);
  });

  it.each([
    ["no request", ""],
    ["a malformed request", "?request=not-a-request"],
    ["a too-short id", "?request=req_short"],
    ["another parameter only", "?org=acme"],
  ])("sends no query for %s", (_label, search) => {
    expect(authConfigUrl(PINS, search)).toBe("/api/v1/auth/config");
  });
});
