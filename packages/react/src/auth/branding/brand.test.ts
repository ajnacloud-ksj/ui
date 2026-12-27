// @vitest-environment node
import { describe, expect, it } from "vitest";

import {
  type AppBrand,
  brandLogoSource,
  cachedBrandName,
  LOGO_URL_MAX_LENGTH,
  logoMark,
  orgLogoUrl,
  POWERED_BY_PREFIX,
  poweredByLine,
  resolveBrand,
  safeLogoUrl,
} from "./brand";

const LOGO =
  "https://branding.example.test/orgs/acme/logo-0123456789abcdef.png";
const DEVICE_LOGO = "https://device.example.test/saved.png";
const APP: AppBrand = { name: "Example App", logoUrl: "/app-mark.png" };
const ICON_APP: AppBrand = { name: "Example App" };
const ACME = { tenant_id: "acme", display_name: "Acme Works", logo_url: LOGO };

describe("safeLogoUrl", () => {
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
    ["http", "http://branding.example.test/logo.png"],
    ["https with no host slashes (resolves against the page)", "https:evil"],
    ["https with one slash (a same-origin path)", "https:/api/v1/x"],
    ["https with three slashes", "https:///branding.example.test/l.png"],
    ["https with no host", "https://"],
    ["https with a path only", "https:///"],
    ["backslashes in place of the slashes", "https:\\\\h.test\\l.png"],
    ["one backslash after the scheme", "https:/\\h.test/l.png"],
    ["a backslash in the path", "https://h.test\\l.png"],
    ["a username and password", "https://u:p@h.test/l.png"],
    ["a username", "https://u@h.test/l.png"],
    ["an empty userinfo", "https://@h.test/l.png"],
    ["an empty username and password", "https://:@h.test/l.png"],
    ["a space before the address", ` ${LOGO}`],
    ["a space after the address", `${LOGO} `],
    ["a line break after the address", `${LOGO}\n`],
    ["a space in the host", "https://h .test/l.png"],
    ["a space in the path", "https://h.test/a b.png"],
    ["a tab in the host", "https://h\t.test/l.png"],
    ["a line break in the address", "https://h.test/l\n.png"],
    ["a control character", "https://h.test/l\u0000.png"],
    ["an over-long address", LOGO.padEnd(LOGO_URL_MAX_LENGTH + 1, "a")],
    ["a relative path", "/acme.png"],
    ["a protocol-relative address", "//branding.example.test/logo.png"],
    ["javascript", "javascript:alert(1)"],
    ["a data address", "data:image/svg+xml;base64,AAAA"],
    ["a blob address", "blob:https://branding.example.test/1"],
    ["text that is not an address", "not a url"],
    ["an empty string", ""],
    ["a number", 7],
    ["an object", { href: LOGO }],
    ["null", null],
    ["undefined", undefined],
  ])("refuses %s", (_name, value) => {
    expect(safeLogoUrl(value)).toBeNull();
  });
});

describe("orgLogoUrl", () => {
  it("is the config's https logo, or null", () => {
    expect(orgLogoUrl(ACME)).toBe(LOGO);
    expect(orgLogoUrl({ ...ACME, logo_url: "http://x.test/l.png" })).toBeNull();
    expect(orgLogoUrl({ tenant_id: "acme" })).toBeNull();
    expect(orgLogoUrl(null)).toBeNull();
  });
});

describe("brandLogoSource", () => {
  it("the platform's logo wins over a logo saved on the device", () => {
    expect(
      brandLogoSource({ config: ACME, device: { logoUrl: DEVICE_LOGO } }),
    ).toEqual({ url: LOGO, source: "platform" });
  });

  it("a device logo is used only when it passes the address rule", () => {
    expect(
      brandLogoSource({ config: null, device: { logoUrl: DEVICE_LOGO } }),
    ).toEqual({ url: DEVICE_LOGO, source: "device" });
    expect(
      brandLogoSource({
        config: { tenant_id: "acme" },
        device: { logoUrl: "http://device.example.test/saved.png" },
      }),
    ).toBeNull();
    expect(brandLogoSource({ config: null })).toBeNull();
  });
});

describe("resolveBrand: the organisation's brand", () => {
  it("a platform logo that loaded: the logo, the name and the Powered-by line", () => {
    expect(
      resolveBrand({
        app: APP,
        config: ACME,
        companyName: "Session Company",
        logoLoad: "loaded",
      }),
    ).toEqual({
      org: true,
      name: "Acme Works",
      logoUrl: LOGO,
      logoSource: "platform",
      logoState: "custom",
      poweredBy: "Powered by Example App",
    });
  });

  it("a platform logo still loading: the name, no image yet", () => {
    expect(
      resolveBrand({ app: APP, config: ACME, logoLoad: "loading" }),
    ).toMatchObject({
      org: true,
      name: "Acme Works",
      logoUrl: null,
      logoState: "loading",
    });
  });

  it("a platform logo that failed: the NAME, never the app's own image", () => {
    expect(
      resolveBrand({ app: APP, config: ACME, logoLoad: "failed" }),
    ).toMatchObject({
      org: true,
      name: "Acme Works",
      logoUrl: null,
      logoState: "failed",
      poweredBy: "Powered by Example App",
    });
  });

  it("the name: display_name, then the session's company, then the tenant id", () => {
    const logoOnly = { tenant_id: "acme", logo_url: LOGO };
    const name = (config: object, companyName?: string | null, tenant = "") =>
      resolveBrand({
        app: APP,
        config,
        companyName,
        tenant,
        logoLoad: "loaded",
      }).name;
    expect(name({ ...logoOnly, display_name: "  Acme Works " }, "Co")).toBe(
      "Acme Works",
    );
    expect(name(logoOnly, " Session Co ")).toBe("Session Co");
    expect(name(logoOnly, null)).toBe("acme");
    expect(name({ ...logoOnly, display_name: " \t " }, " ")).toBe("acme");
    expect(name({ logo_url: LOGO }, null, "acme-door")).toBe("acme-door");
    expect(name({ ...logoOnly, display_name: 7 }, null)).toBe("acme");
  });

  it("the app's no-logo name is never used for an organisation", () => {
    expect(
      resolveBrand({
        app: APP,
        config: ACME,
        ownName: "Own Name",
        device: { name: "Device Name", logoUrl: DEVICE_LOGO },
        logoLoad: "loaded",
      }),
    ).toMatchObject({ org: true, name: "Acme Works", logoUrl: LOGO });
  });
});

describe("resolveBrand: no platform logo", () => {
  const noLogo = { tenant_id: "acme", display_name: "Acme Works" };

  it("the app's own brand, with no Powered-by line", () => {
    expect(
      resolveBrand({ app: APP, config: null, logoLoad: "loaded" }),
    ).toEqual({
      org: false,
      name: "Example App",
      logoUrl: "/app-mark.png",
      logoSource: null,
      logoState: "default",
      poweredBy: null,
    });
  });

  it("an app whose mark is an icon has no image", () => {
    expect(
      resolveBrand({ app: ICON_APP, config: noLogo, logoLoad: "loaded" }),
    ).toMatchObject({ org: false, logoUrl: null, logoState: "default" });
  });

  it("the name is the app's own rule: its no-logo name, as given", () => {
    expect(
      resolveBrand({
        app: APP,
        config: noLogo,
        companyName: "Session Co",
        ownName: "Acme Works",
        logoLoad: "loaded",
      }),
    ).toMatchObject({ org: false, name: "Acme Works", poweredBy: null });
    expect(
      resolveBrand({
        app: APP,
        config: noLogo,
        ownName: "  ",
        logoLoad: "loaded",
      }).name,
    ).toBe("Example App");
    expect(
      resolveBrand({
        app: APP,
        config: null,
        device: { name: " Saved Name " },
        logoLoad: "loaded",
      }).name,
    ).toBe("Saved Name");
  });

  it.each([
    "http://branding.example.test/logo.png",
    "/acme.png",
    "https:/api/v1/x",
    "javascript:alert(1)",
  ])("a platform logo that fails the rule (%s) is ignored", (logo_url) => {
    const brand = resolveBrand({
      app: APP,
      config: { ...ACME, logo_url },
      logoLoad: "loaded",
    });
    expect(brand).toMatchObject({
      org: false,
      name: "Example App",
      logoUrl: "/app-mark.png",
      poweredBy: null,
    });
  });

  it("a logo saved on the device is shown, and NEVER makes an organisation", () => {
    for (const logoLoad of ["loading", "loaded", "failed"] as const) {
      const brand = resolveBrand({
        app: APP,
        config: noLogo,
        device: { name: "Saved Name", logoUrl: DEVICE_LOGO },
        logoLoad,
      });
      expect(brand.org).toBe(false);
      expect(brand.poweredBy).toBeNull();
      expect(brand.name).toBe("Saved Name");
    }
    expect(
      resolveBrand({
        app: APP,
        config: null,
        device: { logoUrl: DEVICE_LOGO },
        logoLoad: "loaded",
      }),
    ).toMatchObject({
      logoUrl: DEVICE_LOGO,
      logoSource: "device",
      logoState: "custom",
    });
  });

  it("a device logo still loading: no image yet", () => {
    expect(
      resolveBrand({
        app: APP,
        config: null,
        device: { logoUrl: DEVICE_LOGO },
        logoLoad: "loading",
      }),
    ).toMatchObject({
      logoUrl: null,
      logoSource: "device",
      logoState: "loading",
    });
  });

  it("a device logo that failed: the app's own mark", () => {
    expect(
      resolveBrand({
        app: APP,
        config: null,
        device: { logoUrl: DEVICE_LOGO },
        logoLoad: "failed",
      }),
    ).toMatchObject({
      org: false,
      logoUrl: "/app-mark.png",
      logoSource: "device",
      logoState: "failed",
    });
  });

  it.each([
    "http://device.example.test/saved.png",
    "data:image/png;base64,AAAA",
    "/saved.png",
  ])("a device logo that is not https (%s) is not shown", (logoUrl) => {
    expect(
      resolveBrand({
        app: ICON_APP,
        config: null,
        device: { logoUrl },
        logoLoad: "loaded",
      }),
    ).toMatchObject({
      org: false,
      logoUrl: null,
      logoSource: null,
      logoState: "default",
    });
  });
});

describe("logoMark", () => {
  const org = (logoLoad: "loading" | "loaded" | "failed") =>
    resolveBrand({ app: APP, config: ACME, logoLoad });

  it("an image, until its address is known broken", () => {
    expect(logoMark(org("loaded"), null)).toBe("image");
    expect(logoMark(org("loaded"), LOGO)).toBe("initial");
  });

  it("a logo that has not answered is pending", () => {
    expect(logoMark(org("loading"), null)).toBe("pending");
  });

  it("an organisation's failed logo is its initial", () => {
    expect(logoMark(org("failed"), null)).toBe("initial");
  });

  it("without an organisation it is the app's own mark", () => {
    const icon = resolveBrand({
      app: ICON_APP,
      config: null,
      logoLoad: "loaded",
    });
    expect(logoMark(icon, null)).toBe("own");
    const device = resolveBrand({
      app: ICON_APP,
      config: null,
      device: { logoUrl: DEVICE_LOGO },
      logoLoad: "loaded",
    });
    expect(logoMark(device, null)).toBe("image");
    expect(logoMark(device, DEVICE_LOGO)).toBe("own");
  });
});

describe("the Powered-by parts", () => {
  it("gives the prefix and the plain line", () => {
    expect(POWERED_BY_PREFIX).toBe("Powered by");
    expect(poweredByLine("Example App")).toBe("Powered by Example App");
  });
});

describe("cachedBrandName", () => {
  it("the organisation's name when the cached config has a platform logo", () => {
    expect(cachedBrandName({ app: APP, config: ACME, tenant: "acme" })).toBe(
      "Acme Works",
    );
  });

  it("the app's own name otherwise", () => {
    expect(cachedBrandName({ app: APP, config: null, tenant: "acme" })).toBe(
      "Example App",
    );
    expect(
      cachedBrandName({
        app: APP,
        config: { tenant_id: "acme", display_name: "Acme Works" },
        ownName: "Own Name",
      }),
    ).toBe("Own Name");
  });
});
