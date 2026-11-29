/**
 * The 401 SIGN_IN_REQUIRED (ajna-cloud-sdk 4.10.0). Its `sign_in_url` is accepted only when its
 * text is exactly this page's own start. The union of the app UIs' cases, with the strictest rule.
 */
import { describe, expect, it } from "vitest";

import {
  acceptedSignInUrl,
  isSignInRequired,
  SIGN_IN_REQUIRED_CODE,
} from "./sign-in-required";

const DOOR = "https://acme.myapp.example.test";
const START = `${DOOR}/api/v1/auth/oidc/start`;

describe("isSignInRequired", () => {
  it("is true only for a 401 with code SIGN_IN_REQUIRED", () => {
    expect(
      isSignInRequired(401, {
        code: SIGN_IN_REQUIRED_CODE,
        sign_in_url: START,
      }),
    ).toBe(true);
    expect(isSignInRequired(401, { code: SIGN_IN_REQUIRED_CODE })).toBe(true);
  });

  it.each([
    ["another code", 401, { code: "TOKEN_EXPIRED", sign_in_url: START }],
    ["no code", 401, { sign_in_url: START }],
    ["a 403", 403, { code: SIGN_IN_REQUIRED_CODE }],
    ["no status", undefined, { code: SIGN_IN_REQUIRED_CODE }],
    ["no body", 401, null],
    ["a string body", 401, "SIGN_IN_REQUIRED"],
  ])("is false for %s", (_, status, body) => {
    expect(isSignInRequired(status, body)).toBe(false);
  });
});

describe("acceptedSignInUrl", () => {
  it("accepts this page's own start", () => {
    expect(acceptedSignInUrl(START, START)).toBe(START);
  });

  it.each([
    ["another site", "https://evil.example/api/v1/auth/oidc/start"],
    [
      "another door of the same app",
      "https://other.myapp.example.test/api/v1/auth/oidc/start",
    ],
    [
      "http on the same host",
      "http://acme.myapp.example.test/api/v1/auth/oidc/start",
    ],
    ["a port", "https://acme.myapp.example.test:8443/api/v1/auth/oidc/start"],
    [
      "the default port written out",
      "https://acme.myapp.example.test:443/api/v1/auth/oidc/start",
    ],
    ["another case", "https://ACME.myapp.example.test/api/v1/auth/oidc/start"],
    ["another path", `${DOOR}/api/v1/auth/oidc/callback`],
    ["a data path", `${DOOR}/api/v1/items`],
    ["a path prefix", `${START}/x`],
    ["a trailing slash", `${START}/`],
    ["a dot segment", `${DOOR}/api/v1/x/../auth/oidc/start`],
    ["an encoded slash", `${DOOR}/api/v1/auth%2Foidc/start`],
    ["a query", `${START}?return=//evil.example`],
    ["an empty query", `${START}?`],
    ["a fragment", `${START}#x`],
    ["userinfo", "https://u@acme.myapp.example.test/api/v1/auth/oidc/start"],
    ["a relative path", "/api/v1/auth/oidc/start"],
    ["protocol-relative", "//acme.myapp.example.test/api/v1/auth/oidc/start"],
    ["javascript:", "javascript:alert(1)"],
    ["not a URL", "not a url"],
    ["empty", ""],
  ])("refuses %s", (_, raw) => {
    expect(acceptedSignInUrl(raw, START)).toBeNull();
  });

  it.each([[undefined], [null], [42], [{ href: START }]])(
    "refuses a non-string %j",
    (raw) => {
      expect(acceptedSignInUrl(raw, START)).toBeNull();
    },
  );

  it("refuses everything when the page has no same-origin start (a cross-origin API)", () => {
    expect(acceptedSignInUrl(START, null)).toBeNull();
  });
});
