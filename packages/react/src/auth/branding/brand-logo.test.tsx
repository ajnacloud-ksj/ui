import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { type AppBrand, resolveBrand } from "./brand";
import { BrandLogo } from "./brand-logo";

const LOGO = "https://branding.example.test/logo.png";
const DEVICE_LOGO = "https://device.example.test/saved.png";
const APP: AppBrand = { name: "Example App" };
const ACME = { tenant_id: "acme", display_name: "Acme Works", logo_url: LOGO };
const OWN = <i data-testid="own-mark">own mark</i>;

const org = (logoLoad: "loading" | "loaded" | "failed") =>
  resolveBrand({ app: APP, config: ACME, logoLoad });

describe("BrandLogo", () => {
  it("a logo that loaded: a plain <img> that sends no referrer", () => {
    const { container } = render(
      <BrandLogo brand={org("loaded")} className="h-8 w-8" fallback={OWN} />,
    );
    const image = screen.getByRole("img", { name: "Acme Works" });
    expect(image.tagName).toBe("IMG");
    expect(image.getAttribute("src")).toBe(LOGO);
    expect(image.getAttribute("referrerpolicy")).toBe("no-referrer");
    expect(image.className).toContain("h-8 w-8");
    expect(screen.queryByTestId("own-mark")).toBeNull();
    expect(container.innerHTML).not.toContain("style=");
    expect(container.innerHTML).not.toContain("url(");
  });

  it("takes the alt text from the host (empty next to a visible name)", () => {
    const { container } = render(
      <BrandLogo brand={org("loaded")} className="h-8 w-8" alt="" />,
    );
    expect(container.querySelector("img")?.getAttribute("alt")).toBe("");
  });

  it("the <img> itself fails: its onError swaps to the organisation's initial", () => {
    const { container } = render(
      <BrandLogo brand={org("loaded")} className="h-8 w-8" fallback={OWN} />,
    );
    fireEvent.error(container.querySelector("img") as HTMLImageElement);
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByRole("img", { name: "Acme Works" }).textContent).toBe(
      "A",
    );
    expect(screen.queryByTestId("own-mark")).toBeNull();
  });

  it("a logo that failed to load: the initial with the name, never a broken image", () => {
    const { container } = render(
      <BrandLogo brand={org("failed")} className="h-8 w-8" fallback={OWN} />,
    );
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByRole("img", { name: "Acme Works" }).textContent).toBe(
      "A",
    );
  });

  it("a logo still loading: a neutral placeholder of the same size", () => {
    const { container } = render(
      <BrandLogo brand={org("loading")} className="h-8 w-8" fallback={OWN} />,
    );
    expect(container.querySelector("img")).toBeNull();
    expect(screen.queryByRole("img")).toBeNull();
    expect(screen.queryByTestId("own-mark")).toBeNull();
    const placeholder = container.firstElementChild as HTMLElement;
    expect(placeholder.getAttribute("aria-hidden")).toBe("true");
    expect(placeholder.className).toContain("h-8 w-8");
    expect(placeholder.textContent).toBe("");
  });

  it("no brand yet (the config read has not answered): the same placeholder", () => {
    const { container } = render(
      <BrandLogo brand={null} className="h-8 w-8" fallback={OWN} />,
    );
    expect(container.firstElementChild?.getAttribute("aria-hidden")).toBe(
      "true",
    );
    expect(screen.queryByTestId("own-mark")).toBeNull();
  });

  it("no organisation logo: the app's own mark", () => {
    const brand = resolveBrand({
      app: APP,
      config: { tenant_id: "acme", display_name: "Acme Works" },
      logoLoad: "loaded",
    });
    const { container } = render(
      <BrandLogo brand={brand} className="h-8 w-8" fallback={OWN} />,
    );
    expect(container.innerHTML).toBe('<i data-testid="own-mark">own mark</i>');
  });

  it("no organisation logo and no mark given: the name's initial", () => {
    const brand = resolveBrand({ app: APP, config: null, logoLoad: "loaded" });
    render(<BrandLogo brand={brand} className="h-8 w-8" />);
    expect(screen.getByRole("img", { name: "Example App" }).textContent).toBe(
      "E",
    );
  });

  it("the initial is a whole character, also outside the basic plane", () => {
    const brand = resolveBrand({
      app: APP,
      config: { ...ACME, display_name: "\u{1F331} Works" },
      logoLoad: "failed",
    });
    render(<BrandLogo brand={brand} className="h-8 w-8" />);
    expect(screen.getByRole("img").textContent).toBe("\u{1F331}");
  });

  it("a logo saved on the device: the image; if it breaks, the app's own mark", () => {
    const brand = resolveBrand({
      app: APP,
      config: null,
      device: { logoUrl: DEVICE_LOGO },
      logoLoad: "loaded",
    });
    const { container } = render(
      <BrandLogo brand={brand} className="h-8 w-8" fallback={OWN} />,
    );
    const image = container.querySelector("img") as HTMLImageElement;
    expect(image.getAttribute("src")).toBe(DEVICE_LOGO);
    fireEvent.error(image);
    expect(container.innerHTML).toBe('<i data-testid="own-mark">own mark</i>');
  });

  it("the app's own image that breaks: the app's mark, never a broken image", () => {
    const brand = resolveBrand({
      app: { name: "Example App", logoUrl: "/app-mark.png" },
      config: null,
      logoLoad: "loaded",
    });
    const { container } = render(
      <BrandLogo brand={brand} className="h-8 w-8" fallback={OWN} />,
    );
    fireEvent.error(container.querySelector("img") as HTMLImageElement);
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByTestId("own-mark")).toBeTruthy();
  });

  it("a new address is shown again after an earlier one broke", () => {
    const { container, rerender } = render(
      <BrandLogo brand={org("loaded")} className="h-8 w-8" />,
    );
    fireEvent.error(container.querySelector("img") as HTMLImageElement);
    const next = resolveBrand({
      app: APP,
      config: { ...ACME, logo_url: "https://branding.example.test/new.png" },
      logoLoad: "loaded",
    });
    rerender(<BrandLogo brand={next} className="h-8 w-8" />);
    expect(container.querySelector("img")?.getAttribute("src")).toBe(
      "https://branding.example.test/new.png",
    );
  });

  it("the plate puts the image on a light surface, for a dark background", () => {
    const { container } = render(
      <BrandLogo brand={org("loaded")} className="h-8 w-8" plate />,
    );
    const plate = container.firstElementChild as HTMLElement;
    expect(plate.tagName).toBe("SPAN");
    expect(plate.className).toContain("h-8 w-8");
    expect(plate.className).toContain("bg-white");
    expect(plate.querySelector("img")?.getAttribute("src")).toBe(LOGO);
    fireEvent.error(plate.querySelector("img") as HTMLImageElement);
    expect(container.querySelector(".bg-white")).toBeNull();
  });
});
