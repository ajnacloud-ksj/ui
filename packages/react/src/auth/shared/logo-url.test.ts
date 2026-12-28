// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

import { checkLogoUrl, LOGO_URL_MAX_LENGTH, safeLogoUrl } from "./logo-url";

const LOGO =
  "https://branding.example.test/orgs/acme/logo-0123456789abcdef.png";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("safeLogoUrl: the form of the address", () => {
  it("accepts an absolute https address", () => {
    expect(safeLogoUrl(LOGO)).toBe(LOGO);
  });

  it("returns the PARSED address, never the raw text", () => {
    expect(safeLogoUrl("HTTPS://Branding.Example.TEST:443/Logo.png")).toBe(
      "https://branding.example.test/Logo.png",
    );
  });

  it("accepts an address of exactly the length limit", () => {
    const longest = LOGO.padEnd(LOGO_URL_MAX_LENGTH, "a");
    expect(LOGO_URL_MAX_LENGTH).toBe(2048);
    expect(safeLogoUrl(longest)).toBe(longest);
  });

  it.each([
    ["http", "http://branding.example.test/logo.png", "not_https"],
    ["https with no host slashes", "https:evil", "not_https"],
    [
      "https with one slash (a same-origin path)",
      "https:/api/v1/x",
      "not_https",
    ],
    ["https with three slashes", "https:///h.test/l.png", "not_https"],
    ["https with no host", "https://", "not_https"],
    ["https with a path only", "https:///", "not_https"],
    [
      "backslashes for the slashes",
      "https:\\\\h.test\\l.png",
      "unsafe_character",
    ],
    [
      "one backslash after the scheme",
      "https:/\\h.test/l.png",
      "unsafe_character",
    ],
    ["a backslash in the path", "https://h.test\\l.png", "unsafe_character"],
    ["a username and password", "https://u:p@h.test/l.png", "userinfo"],
    ["a username", "https://u@h.test/l.png", "userinfo"],
    ["an empty userinfo", "https://@h.test/l.png", "userinfo"],
    ["an empty username and password", "https://:@h.test/l.png", "userinfo"],
    ["a space before the address", ` ${LOGO}`, "unsafe_character"],
    ["a space after the address", `${LOGO} `, "unsafe_character"],
    ["a line break after the address", `${LOGO}\n`, "unsafe_character"],
    ["a space in the host", "https://h .test/l.png", "unsafe_character"],
    ["a space in the path", "https://h.test/a b.png", "unsafe_character"],
    ["a tab in the host", "https://h\t.test/l.png", "unsafe_character"],
    [
      "a line break in the address",
      "https://h.test/l\n.png",
      "unsafe_character",
    ],
    ["a control character", "https://h.test/l\u0000.png", "unsafe_character"],
    [
      "an over-long address",
      LOGO.padEnd(LOGO_URL_MAX_LENGTH + 1, "a"),
      "too_long",
    ],
    ["a host that does not parse", "https://h..test:99999/l.png", "not_parsed"],
    ["a relative path", "/acme.png", "not_https"],
    [
      "a protocol-relative address",
      "//branding.example.test/logo.png",
      "not_https",
    ],
    ["javascript", "javascript:alert(1)", "not_https"],
    ["a data address", "data:image/svg+xml;base64,AAAA", "not_https"],
    ["a blob address", "blob:https://branding.example.test/1", "not_https"],
    ["text that is not an address", "not-a-url", "not_https"],
    ["an empty string", "", "not_text"],
    ["a number", 7, "not_text"],
    ["an object", { href: LOGO }, "not_text"],
    ["null", null, "not_text"],
    ["undefined", undefined, "not_text"],
  ])("refuses %s", (_name, value, refusal) => {
    expect(safeLogoUrl(value)).toBeNull();
    expect(checkLogoUrl(value)).toMatchObject({ url: null, refusal });
  });
});

describe("safeLogoUrl: the host list", () => {
  const hosts = ["branding.example.test"];

  it("accepts a listed host, by exact match", () => {
    expect(safeLogoUrl(LOGO, { hosts })).toBe(LOGO);
    expect(safeLogoUrl("https://BRANDING.example.test/l.png", { hosts })).toBe(
      "https://branding.example.test/l.png",
    );
  });

  it.each([
    "https://other.example.test/l.png",
    "https://sub.branding.example.test/l.png",
    "https://branding.example.test.evil.example/l.png",
  ])("refuses a host that is not listed (%s), and names the host", (value) => {
    expect(safeLogoUrl(value, { hosts })).toBeNull();
    expect(checkLogoUrl(value, { hosts })).toEqual({
      url: null,
      host: new URL(value).hostname,
      refusal: "host_not_listed",
    });
  });

  it("an empty list refuses every host; no list limits no host", () => {
    expect(safeLogoUrl(LOGO, { hosts: [] })).toBeNull();
    expect(safeLogoUrl(LOGO)).toBe(LOGO);
  });
});

describe("safeLogoUrl: the page's own host", () => {
  it("refuses a logo on the page's own host (a request with the session cookies)", () => {
    const pageHost = "acme.app.example.test";
    const own = "https://acme.app.example.test/api/v1/x";
    expect(safeLogoUrl(own, { pageHost })).toBeNull();
    expect(checkLogoUrl(own, { pageHost }).refusal).toBe("own_host");
    expect(
      safeLogoUrl("https://ACME.app.example.test:8443/x", { pageHost }),
    ).toBeNull();
    expect(safeLogoUrl(own, { pageHost: "ACME.APP.example.test" })).toBeNull();
    // A listed host does not change this.
    expect(safeLogoUrl(own, { pageHost, hosts: [pageHost] })).toBeNull();
    expect(safeLogoUrl(LOGO, { pageHost })).toBe(LOGO);
  });

  it("reads the page's host from `location` when none is given", () => {
    vi.stubGlobal("location", { hostname: "branding.example.test" });
    expect(safeLogoUrl(LOGO)).toBeNull();
    expect(checkLogoUrl(LOGO).refusal).toBe("own_host");
  });

  it("is safe with no `location` (a server render)", () => {
    vi.stubGlobal("location", undefined);
    expect(safeLogoUrl(LOGO)).toBe(LOGO);
    expect(safeLogoUrl(LOGO, { pageHost: null })).toBe(LOGO);
  });
});
