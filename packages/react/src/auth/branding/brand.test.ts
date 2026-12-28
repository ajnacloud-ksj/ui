// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  type AppBrand,
  brandLogoSource,
  cachedBrandName,
  firstText,
  logoMark,
  orgLogoUrl,
  POWERED_BY_LINE,
  resolveBrand,
  safeLogoUrl,
  slugTitle,
} from "./brand";

const LOGO =
  "https://branding.example.test/orgs/acme/logo-0123456789abcdef.png";
const DEVICE_LOGO = "https://device.example.test/saved.png";
const APP: AppBrand = { name: "Example App", logoUrl: "/app-mark.png" };
const ICON_APP: AppBrand = { name: "Example App" };
const ACME = { tenant_id: "acme", display_name: "Acme Works", logo_url: LOGO };

afterEach(() => {
  vi.restoreAllMocks();
});

describe("safeLogoUrl (the library's one rule, shared/logo-url.ts)", () => {
  it("is the shared rule", () => {
    expect(safeLogoUrl(LOGO)).toBe(LOGO);
    expect(safeLogoUrl("https:/api/v1/x")).toBeNull();
    expect(safeLogoUrl(` ${LOGO}`)).toBeNull();
  });
});

describe("orgLogoUrl", () => {
  it("is the config's https logo, or null", () => {
    expect(orgLogoUrl(ACME)).toBe(LOGO);
    expect(orgLogoUrl({ tenant_id: "acme" })).toBeNull();
    expect(orgLogoUrl(null)).toBeNull();
  });

  it("with a host list, only a listed host passes", () => {
    expect(orgLogoUrl(ACME, ["branding.example.test"])).toBe(LOGO);
    expect(orgLogoUrl(ACME, ["other.example.test"])).toBeNull();
  });
});

describe("a refused platform logo is not silent", () => {
  it("warns ONE time for a value, with the reason and never the address", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const config = {
      tenant_id: "acme",
      logo_url: "http://warn-once.example.test/secret-path.png?token=abc",
    };
    orgLogoUrl(config);
    resolveBrand({ app: APP, config, logoLoad: "loaded" });
    brandLogoSource({ config });
    expect(warn).toHaveBeenCalledTimes(1);
    const line = String(warn.mock.calls[0][0]);
    expect(line).toContain("not_https");
    expect(line).not.toContain("warn-once");
    expect(line).not.toContain("secret-path");
    expect(line).not.toContain("token");
  });

  it("names a host that is not listed by the reason only", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    orgLogoUrl({ logo_url: "https://unlisted-warn.example.test/l.png" }, [
      "branding.example.test",
    ]);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain("host_not_listed");
    expect(String(warn.mock.calls[0][0])).not.toContain("unlisted-warn");
  });

  it("does not warn for no logo, or for a logo that passes", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    orgLogoUrl(ACME);
    orgLogoUrl({ tenant_id: "acme" });
    orgLogoUrl({ tenant_id: "acme", logo_url: "" });
    orgLogoUrl({ tenant_id: "acme", logo_url: null });
    orgLogoUrl(null);
    expect(warn).not.toHaveBeenCalled();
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

  it("the host list limits the PLATFORM logo only", () => {
    const logoHosts = ["branding.example.test"];
    expect(brandLogoSource({ config: ACME, logoHosts, device: null })).toEqual({
      url: LOGO,
      source: "platform",
    });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(
      brandLogoSource({
        config: { ...ACME, logo_url: "https://elsewhere.example.test/l.png" },
        logoHosts,
        device: { logoUrl: DEVICE_LOGO },
      }),
    ).toEqual({ url: DEVICE_LOGO, source: "device" });
  });
});

describe("resolveBrand: the organisation's brand", () => {
  it("a platform logo that loaded: the logo, the names and the Powered-by line", () => {
    expect(
      resolveBrand({
        app: APP,
        config: ACME,
        companyName: "Session Company",
        ownWorkspaceName: "Own Workspace",
        ownAccountName: "Own Account",
        logoLoad: "loaded",
      }),
    ).toEqual({
      org: true,
      name: "Acme Works",
      workspaceName: "Acme Works",
      accountName: "Acme Works",
      logoUrl: LOGO,
      logoSource: "platform",
      logoState: "custom",
      poweredBy: "Powered by Ajna",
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
      poweredBy: "Powered by Ajna",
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

  it("no name at all: the app's name, with the platform's line", () => {
    expect(
      resolveBrand({
        app: APP,
        config: { logo_url: LOGO },
        logoLoad: "loaded",
      }),
    ).toMatchObject({
      org: true,
      name: "Example App",
      logoUrl: LOGO,
      poweredBy: "Powered by Ajna",
    });
  });

  it("the credit line is the app's own words, trimmed", () => {
    const poweredBy = (words: string) =>
      resolveBrand({
        app: { ...APP, poweredBy: words },
        config: ACME,
        logoLoad: "loaded",
      }).poweredBy;
    expect(poweredBy("Powered by Plant Manager")).toBe(
      "Powered by Plant Manager",
    );
    expect(poweredBy("  Powered by Plant Manager \n")).toBe(
      "Powered by Plant Manager",
    );
  });

  it("the app's words stay while the organisation's logo loads, and after it failed", () => {
    for (const logoLoad of ["loading", "failed"] as const) {
      expect(
        resolveBrand({
          app: { ...APP, poweredBy: "Powered by Plant Manager" },
          config: ACME,
          logoLoad,
        }),
      ).toMatchObject({ org: true, poweredBy: "Powered by Plant Manager" });
    }
  });

  it.each([
    ["no value", undefined],
    ["null", null],
    ["an empty text", ""],
    ["white space only", " \t\n "],
    ["a number", 7],
    ["an object", { text: "Powered by Plant Manager" }],
  ])(
    "without the app's words (%s) the credit line is the default",
    (_, words) => {
      expect(
        resolveBrand({
          app: { ...APP, poweredBy: words as string | null | undefined },
          config: ACME,
          logoLoad: "loaded",
        }).poweredBy,
      ).toBe("Powered by Ajna");
    },
  );

  it("the app's no-logo names are never used for an organisation", () => {
    expect(
      resolveBrand({
        app: APP,
        config: ACME,
        ownName: "Own Name",
        ownWorkspaceName: "Own Workspace",
        ownAccountName: "Own Account",
        device: { name: "Device Name", logoUrl: DEVICE_LOGO },
        logoLoad: "loaded",
      }),
    ).toMatchObject({
      org: true,
      name: "Acme Works",
      workspaceName: "Acme Works",
      accountName: "Acme Works",
      logoUrl: LOGO,
    });
  });

  it("a platform logo on a host that is not listed makes no organisation", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(
      resolveBrand({
        app: APP,
        config: ACME,
        logoHosts: ["other.example.test"],
        logoLoad: "loaded",
      }),
    ).toMatchObject({ org: false, name: "Example App", poweredBy: null });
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
      workspaceName: "Example App",
      accountName: "Example App",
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
    ).toMatchObject({
      org: false,
      name: "Acme Works",
      workspaceName: "Acme Works",
      accountName: "Acme Works",
      poweredBy: null,
    });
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

  it("the workspace and account names are the app's own inputs", () => {
    expect(
      resolveBrand({
        app: APP,
        config: noLogo,
        ownWorkspaceName: " Session Co ",
        ownAccountName: "Account Co",
        logoLoad: "loaded",
      }),
    ).toMatchObject({
      org: false,
      name: "Example App",
      workspaceName: "Session Co",
      accountName: "Account Co",
    });
    expect(
      resolveBrand({
        app: APP,
        config: noLogo,
        ownWorkspaceName: null,
        ownAccountName: " ",
        logoLoad: "loaded",
      }),
    ).toMatchObject({
      workspaceName: "Example App",
      accountName: "Example App",
    });
  });

  it.each([
    "http://branding.example.test/logo.png",
    "/acme.png",
    "https:/api/v1/x",
    "javascript:alert(1)",
  ])("a platform logo that fails the rule (%s) is ignored", (logo_url) => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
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

  it("the app's credit words are not shown without an organisation's brand", () => {
    const app = { ...APP, poweredBy: "Powered by Plant Manager" };
    expect(
      resolveBrand({ app, config: null, logoLoad: "loaded" }).poweredBy,
    ).toBeNull();
    expect(
      resolveBrand({ app, config: noLogo, logoLoad: "loaded" }).poweredBy,
    ).toBeNull();
    for (const logoLoad of ["loading", "loaded", "failed"] as const) {
      const brand = resolveBrand({
        app,
        config: noLogo,
        device: { name: "Saved Name", logoUrl: DEVICE_LOGO },
        logoLoad,
      });
      expect(brand.logoSource).toBe("device");
      expect(brand.poweredBy).toBeNull();
    }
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
        logoHosts: ["branding.example.test"],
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

describe("the text helpers", () => {
  it("the default credit line is ONE platform text, with no app name in it", () => {
    expect(POWERED_BY_LINE).toBe("Powered by Ajna");
    for (const name of ["Example App", "Another App"]) {
      expect(
        resolveBrand({ app: { name }, config: ACME, logoLoad: "loaded" })
          .poweredBy,
      ).toBe(POWERED_BY_LINE);
    }
  });

  it("firstText is the first value with text, trimmed, or null", () => {
    expect(firstText(null, "  ", 7, " Session Co ", "Later")).toBe(
      "Session Co",
    );
    expect(firstText(undefined, "")).toBeNull();
    expect(firstText()).toBeNull();
  });

  it("slugTitle writes a tenant slug as words", () => {
    expect(slugTitle("acme-works_north")).toBe("Acme Works North");
    expect(slugTitle("")).toBeNull();
    expect(slugTitle(null)).toBeNull();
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

  it("the app's credit words do not change the name", () => {
    const app = { ...APP, poweredBy: "Powered by Plant Manager" };
    expect(cachedBrandName({ app, config: ACME, tenant: "acme" })).toBe(
      "Acme Works",
    );
    expect(cachedBrandName({ app, config: null, tenant: "acme" })).toBe(
      "Example App",
    );
  });
});
