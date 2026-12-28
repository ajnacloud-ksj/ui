import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import { type AppBrand, resolveBrand } from "./brand";
import { applyFavicon, faviconLogoUrl, useBrandFavicon } from "./favicon";

const LOGO = "https://branding.example.test/logo.png";
const DEVICE_LOGO = "https://device.example.test/saved.png";
const APP: AppBrand = { name: "Example App", logoUrl: "/app-mark.png" };
const ACME = { tenant_id: "acme", display_name: "Acme Works", logo_url: LOGO };
const APP_ICON = { href: "/favicon.svg", type: "image/svg+xml" };

const org = (logoLoad: "loading" | "loaded" | "failed") =>
  resolveBrand({ app: APP, config: ACME, logoLoad });

function iconLink(): HTMLLinkElement {
  return document.querySelector('link[rel~="icon"]') as HTMLLinkElement;
}

beforeEach(() => {
  document.head.innerHTML =
    '<link rel="icon" type="image/svg+xml" href="/favicon.svg">';
});

describe("faviconLogoUrl (the gate)", () => {
  it("is the logo only after it passed the rule AND loaded", () => {
    expect(faviconLogoUrl(org("loaded"))).toBe(LOGO);
    expect(faviconLogoUrl(org("loading"))).toBeNull();
    expect(faviconLogoUrl(org("failed"))).toBeNull();
    expect(faviconLogoUrl(null)).toBeNull();
  });

  it("is never the app's own image", () => {
    const own = resolveBrand({ app: APP, config: null, logoLoad: "loaded" });
    expect(own.logoUrl).toBe("/app-mark.png");
    expect(faviconLogoUrl(own)).toBeNull();
  });

  it("is a loaded logo saved on the device", () => {
    const device = resolveBrand({
      app: APP,
      config: null,
      device: { logoUrl: DEVICE_LOGO },
      logoLoad: "loaded",
    });
    expect(faviconLogoUrl(device)).toBe(DEVICE_LOGO);
  });
});

describe("applyFavicon", () => {
  it("sets the tab icon to the logo, with no referrer and no type hint", () => {
    applyFavicon(LOGO, APP_ICON);
    expect(iconLink().getAttribute("href")).toBe(LOGO);
    expect(iconLink().getAttribute("referrerpolicy")).toBe("no-referrer");
    expect(iconLink().hasAttribute("type")).toBe(false);
  });

  it("restores the app's icon for null", () => {
    applyFavicon(LOGO, APP_ICON);
    applyFavicon(null, APP_ICON);
    expect(iconLink().getAttribute("href")).toBe("/favicon.svg");
    expect(iconLink().getAttribute("type")).toBe("image/svg+xml");
    expect(iconLink().hasAttribute("referrerpolicy")).toBe(false);
  });

  it.each([
    "https:/api/v1/x",
    "http://branding.example.test/logo.png",
    "/x.png",
  ])(
    "an address that fails the rule (%s) restores the app's icon",
    (address) => {
      applyFavicon(LOGO, APP_ICON);
      applyFavicon(address, APP_ICON);
      expect(iconLink().getAttribute("href")).toBe("/favicon.svg");
    },
  );

  it("changes the FIRST icon link only; the other icon links stay", () => {
    document.head.innerHTML =
      '<link rel="icon" type="image/svg+xml" href="/favicon.svg">' +
      '<link rel="icon" sizes="32x32" href="/favicon-32.png">' +
      '<link rel="apple-touch-icon" href="/apple-touch-icon.png">';
    const links = () =>
      [...document.head.querySelectorAll("link")].map((link) =>
        link.getAttribute("href"),
      );
    applyFavicon(LOGO, APP_ICON);
    expect(links()).toEqual([LOGO, "/favicon-32.png", "/apple-touch-icon.png"]);
    applyFavicon(null, APP_ICON);
    expect(links()).toEqual([
      "/favicon.svg",
      "/favicon-32.png",
      "/apple-touch-icon.png",
    ]);
  });

  it("adds the icon link when the page has none", () => {
    document.head.innerHTML = "";
    applyFavicon(LOGO, { href: "/favicon.ico" });
    expect(iconLink().getAttribute("href")).toBe(LOGO);
    applyFavicon(null, { href: "/favicon.ico" });
    expect(iconLink().getAttribute("href")).toBe("/favicon.ico");
    expect(iconLink().hasAttribute("type")).toBe(false);
  });
});

describe("useBrandFavicon", () => {
  it("follows the brand, and restores the app's icon on unmount", () => {
    const view = renderHook(({ brand }) => useBrandFavicon(brand, APP_ICON), {
      initialProps: { brand: org("loading") },
    });
    expect(iconLink().getAttribute("href")).toBe("/favicon.svg");
    view.rerender({ brand: org("loaded") });
    expect(iconLink().getAttribute("href")).toBe(LOGO);
    view.rerender({ brand: org("failed") });
    expect(iconLink().getAttribute("href")).toBe("/favicon.svg");
    view.rerender({ brand: org("loaded") });
    view.unmount();
    expect(iconLink().getAttribute("href")).toBe("/favicon.svg");
  });
});
