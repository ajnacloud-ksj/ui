import {
  QueryClient,
  QueryClientProvider,
  useIsFetching,
  useQuery,
} from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LOGO_LOAD_TIMEOUT_MS, LOGO_REFERRER_POLICY } from "./brand";
import {
  countsForProgress,
  loadLogo,
  LOGO_LOAD_ERROR,
  LOGO_QUERY_META,
  type LogoImage,
  logoLoadState,
  logoQuery,
} from "./logo-query";

const LOGO = "https://branding.example.test/logo.png";

/** Records the order of the writes: the referrer policy must be set before the request starts. */
function fakeImage(): LogoImage & { writes: string[] } {
  const writes: string[] = [];
  const state = { src: "", referrerPolicy: "" };
  return {
    writes,
    onload: null,
    onerror: null,
    get src() {
      return state.src;
    },
    set src(value: string) {
      writes.push("src");
      state.src = value;
    },
    get referrerPolicy() {
      return state.referrerPolicy;
    },
    set referrerPolicy(value: string) {
      writes.push("referrerPolicy");
      state.referrerPolicy = value;
    },
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("loadLogo", () => {
  it("resolves when the image loads", async () => {
    const image = fakeImage();
    const loading = loadLogo(LOGO, () => image);
    expect(image.src).toBe(LOGO);
    (image.onload as () => void)();
    await expect(loading).resolves.toBe(LOGO);
  });

  it("rejects with a named error when the image cannot be loaded", async () => {
    const image = fakeImage();
    const loading = loadLogo(LOGO, () => image);
    (image.onerror as () => void)();
    await expect(loading).rejects.toThrow(LOGO_LOAD_ERROR);
  });

  it("sends no referrer: the policy is set before the request starts", () => {
    const image = fakeImage();
    void loadLogo(LOGO, () => image).catch(() => {});
    expect(LOGO_REFERRER_POLICY).toBe("no-referrer");
    expect(image.referrerPolicy).toBe(LOGO_REFERRER_POLICY);
    expect(image.writes).toEqual(["referrerPolicy", "src"]);
  });

  it("a host that never answers fails after the time limit", async () => {
    vi.useFakeTimers();
    expect(LOGO_LOAD_TIMEOUT_MS).toBe(10_000);
    const image = fakeImage();
    const outcome = loadLogo(LOGO, () => image).then(
      () => "loaded",
      (error: Error) => error.message,
    );
    await vi.advanceTimersByTimeAsync(LOGO_LOAD_TIMEOUT_MS - 1);
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    await expect(outcome).resolves.toBe(LOGO_LOAD_ERROR);
    expect(vi.getTimerCount()).toBe(0);
    // A late answer changes nothing: the handlers are released.
    expect(image.onload).toBeNull();
    expect(image.onerror).toBeNull();
  });

  it("leaves no timer behind once the image answered", async () => {
    vi.useFakeTimers();
    const loaded = fakeImage();
    const loading = loadLogo(LOGO, () => loaded);
    (loaded.onload as () => void)();
    await loading;
    const failed = fakeImage();
    const failing = loadLogo(LOGO, () => failed).catch(() => {});
    (failed.onerror as () => void)();
    await failing;
    expect(vi.getTimerCount()).toBe(0);
  });

  it("refuses an address that does not pass the rule, with no request", async () => {
    const createImage = vi.fn(fakeImage);
    await expect(loadLogo("https:/api/v1/x", createImage)).rejects.toThrow(
      LOGO_LOAD_ERROR,
    );
    expect(createImage).not.toHaveBeenCalled();
  });
});

describe("logoQuery", () => {
  it("runs only with an address, once, and names its own progress", () => {
    expect(logoQuery(null).enabled).toBe(false);
    expect(logoQuery(LOGO)).toMatchObject({
      enabled: true,
      retry: false,
      retryOnMount: false,
      staleTime: Infinity,
      gcTime: Infinity,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
      meta: { handlesOwnProgress: true },
    });
    expect(logoQuery(LOGO).queryKey).toEqual(["ajna-brand-logo", LOGO]);
    expect(LOGO_QUERY_META).toEqual({ handlesOwnProgress: true });
  });
});

describe("logoLoadState", () => {
  it("maps the query's status", () => {
    expect(logoLoadState("pending")).toBe("loading");
    expect(logoLoadState("success")).toBe("loaded");
    expect(logoLoadState("error")).toBe("failed");
  });
});

describe("countsForProgress", () => {
  it("leaves out a query that handles its own progress", () => {
    expect(countsForProgress({ meta: LOGO_QUERY_META })).toBe(false);
    expect(countsForProgress({ meta: { other: true } })).toBe(true);
    expect(countsForProgress({})).toBe(true);
  });
});

describe("the logo query with a real client", () => {
  function setup() {
    const images: Array<ReturnType<typeof fakeImage>> = [];
    const createImage = () => {
      const image = fakeImage();
      images.push(image);
      return image;
    };
    const client = new QueryClient();
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    function Observer({ id }: { id: string }) {
      const logo = useQuery(logoQuery(LOGO, createImage));
      const busy = useIsFetching({ predicate: countsForProgress });
      return (
        <p data-testid={id}>
          {logoLoadState(logo.status)}:{busy}
        </p>
      );
    }
    return { images, client, wrapper, Observer };
  }

  it("a failed load does not run again when a second observer mounts", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { images, wrapper: Wrapper, Observer } = setup();
    const view = render(
      <Wrapper>
        <Observer id="first" />
      </Wrapper>,
    );
    expect(screen.getByTestId("first").textContent).toBe("loading:0");
    expect(images).toHaveLength(1);
    act(() => (images[0].onerror as () => void)());
    await waitFor(() =>
      expect(screen.getByTestId("first").textContent).toBe("failed:0"),
    );

    view.rerender(
      <Wrapper>
        <Observer id="first" />
        <Observer id="second" />
      </Wrapper>,
    );
    // The second observer shows the failure at once, and still does after the query's timers.
    expect(screen.getByTestId("second").textContent).toBe("failed:0");
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(screen.getByTestId("second").textContent).toBe("failed:0");
    expect(images).toHaveLength(1);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("a loaded logo is kept: a later observer starts no request", async () => {
    const { images, wrapper: Wrapper, Observer } = setup();
    const view = render(
      <Wrapper>
        <Observer id="first" />
      </Wrapper>,
    );
    act(() => (images[0].onload as () => void)());
    await waitFor(() =>
      expect(screen.getByTestId("first").textContent).toBe("loaded:0"),
    );
    view.unmount();
    render(
      <Wrapper>
        <Observer id="second" />
      </Wrapper>,
    );
    expect(screen.getByTestId("second").textContent).toBe("loaded:0");
    expect(images).toHaveLength(1);
  });
});
