import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AppBrand } from "./brand";
import { useOrgBrand, type UseOrgBrandOptions } from "./use-org-brand";

const LOGO = "https://branding.example.test/logo.png";
const DEVICE_LOGO = "https://device.example.test/saved.png";
const APP: AppBrand = { name: "Example App", logoUrl: "/app-mark.png" };
const ACME = { tenant_id: "acme", display_name: "Acme Works", logo_url: LOGO };

interface FakeImage {
  src: string;
  onload: (() => void) | null;
  onerror: (() => void) | null;
}
let images: FakeImage[] = [];

beforeEach(() => {
  images = [];
  vi.stubGlobal(
    "Image",
    class {
      src = "";
      referrerPolicy = "";
      onload = null;
      onerror = null;
      constructor() {
        images.push(this);
      }
    },
  );
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function run(options: Partial<UseOrgBrandOptions>) {
  const client = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return renderHook(
    (props: Partial<UseOrgBrandOptions>) =>
      useOrgBrand({ app: APP, config: null, configStatus: "ready", ...props }),
    { wrapper, initialProps: options },
  );
}

/** The image answers; then wait for the query to tell its readers (it does so on a timer). */
async function settle(
  image: FakeImage,
  event: "onload" | "onerror",
  logoState: () => string | undefined,
) {
  act(() => image[event]?.());
  await waitFor(() => expect(logoState()).not.toBe("loading"));
}

describe("useOrgBrand", () => {
  it("a config with a platform logo: the name at once, the logo when it loaded", async () => {
    const { result } = run({ config: ACME, companyName: "Session Co" });
    expect(result.current.status).toBe("ready");
    expect(result.current.brand).toMatchObject({
      org: true,
      name: "Acme Works",
      logoUrl: null,
      logoState: "loading",
    });
    expect(images.map((image) => image.src)).toEqual([LOGO]);
    await settle(images[0], "onload", () => result.current.brand?.logoState);
    expect(result.current.brand).toMatchObject({
      org: true,
      logoUrl: LOGO,
      logoState: "custom",
      poweredBy: "Powered by Ajna",
    });
  });

  it("a platform logo that fails: the organisation's name, no image", async () => {
    const { result } = run({ config: ACME });
    await settle(images[0], "onerror", () => result.current.brand?.logoState);
    expect(result.current.status).toBe("ready");
    expect(result.current.brand).toMatchObject({
      org: true,
      name: "Acme Works",
      logoUrl: null,
      logoState: "failed",
    });
  });

  it("the app's credit words pass through, for an organisation's brand only", async () => {
    const app = { ...APP, poweredBy: " Powered by Plant Manager " };
    const org = run({ app, config: ACME });
    expect(org.result.current.brand?.poweredBy).toBe(
      "Powered by Plant Manager",
    );
    await settle(
      images[0],
      "onload",
      () => org.result.current.brand?.logoState,
    );
    expect(org.result.current.brand).toMatchObject({
      org: true,
      logoUrl: LOGO,
      poweredBy: "Powered by Plant Manager",
    });
    const own = run({ app, config: { tenant_id: "acme" } });
    expect(own.result.current.brand).toMatchObject({
      org: false,
      poweredBy: null,
    });
  });

  it("the config read has not answered: loading, no brand, no logo request", () => {
    const { result } = run({ config: undefined, configStatus: "loading" });
    expect(result.current).toEqual({ status: "loading", brand: null });
    expect(images).toHaveLength(0);
  });

  it("a FAILED config read: the failed state, never the app's own brand", () => {
    const { result } = run({
      config: ACME,
      configStatus: "failed",
      ownName: "Own Name",
      device: { logoUrl: DEVICE_LOGO },
    });
    expect(result.current).toEqual({ status: "failed", brand: null });
    expect(images).toHaveLength(0);
  });

  it("no platform logo: the app's own brand with its no-logo name", () => {
    const { result } = run({
      config: { tenant_id: "acme", display_name: "Acme Works" },
      companyName: "Session Co",
      ownName: "Session Co",
      ownWorkspaceName: "Workspace Co",
    });
    expect(result.current).toEqual({
      status: "ready",
      brand: {
        org: false,
        name: "Session Co",
        workspaceName: "Workspace Co",
        accountName: "Session Co",
        logoUrl: "/app-mark.png",
        logoSource: null,
        logoState: "default",
        poweredBy: null,
      },
    });
    expect(images).toHaveLength(0);
  });

  it("a platform logo that fails the rule never reaches the load check", () => {
    const { result } = run({
      config: { ...ACME, logo_url: "https:/api/v1/x" },
    });
    expect(result.current.brand?.org).toBe(false);
    expect(images).toHaveLength(0);
  });

  it("a logo saved on the device goes through the same check, and makes no organisation", async () => {
    const { result } = run({ device: { name: "Saved", logoUrl: DEVICE_LOGO } });
    expect(images.map((image) => image.src)).toEqual([DEVICE_LOGO]);
    expect(result.current.brand).toMatchObject({ org: false, logoUrl: null });
    await settle(images[0], "onload", () => result.current.brand?.logoState);
    expect(result.current.brand).toMatchObject({
      org: false,
      name: "Saved",
      logoUrl: DEVICE_LOGO,
      logoSource: "device",
      poweredBy: null,
    });
  });

  it("the result is a union: a brand only when ready", () => {
    const { result } = run({ config: ACME });
    const read = result.current;
    // Compiles only when `brand` is not null for `ready`, and null otherwise.
    const name: string | null =
      read.status === "ready" ? read.brand.name : read.brand;
    expect(name).toBe("Acme Works");
  });

  it("the host list reaches the rule: a logo on another host makes no organisation", () => {
    const { result } = run({
      config: ACME,
      logoHosts: ["other.example.test"],
    });
    expect(result.current.brand?.org).toBe(false);
    expect(images).toHaveLength(0);
  });

  it("a config that arrives later starts the logo check then", async () => {
    const { result, rerender } = run({
      config: undefined,
      configStatus: "loading",
    });
    rerender({ config: ACME, configStatus: "ready" });
    expect(result.current.brand?.logoState).toBe("loading");
    await settle(images[0], "onload", () => result.current.brand?.logoState);
    expect(result.current.brand?.logoUrl).toBe(LOGO);
  });
});
