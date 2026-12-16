import { afterEach, describe, expect, it, vi } from "vitest";

const idle = vi.hoisted(() => ({ ended: false, cleared: 0 }));
vi.mock("./idle-timeout", async (real) => ({
  ...(await real<typeof import("./idle-timeout")>()),
  enforceIdleTimeout: () => idle.ended,
  clearIdleState: () => {
    idle.cleared += 1;
  },
}));

// A cookie-mode page whose refresh route answers 200: the result is exactly "refreshed".
vi.mock("./cookie-session", async (real) => ({
  ...(await real<typeof import("./cookie-session")>()),
  cookieModeUrl: (path: string) => `/api/v1${path}`,
  cookieModeHeaders: () => ({}),
}));

const { refreshUnlessIdle } = await import("./bff-signin");

afterEach(() => {
  idle.ended = false;
  idle.cleared = 0;
  vi.unstubAllGlobals();
});

describe("refreshUnlessIdle", () => {
  it("never spends a refresh on an idle-ended session: refused, idle state cleared", async () => {
    idle.ended = true;
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    await expect(refreshUnlessIdle()).resolves.toBe("refused");
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(idle.cleared).toBe(1);
  });

  it("refreshes a session that is not idle", async () => {
    const fetchSpy = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchSpy);
    await expect(refreshUnlessIdle()).resolves.toBe("refreshed");
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(idle.cleared).toBe(0);
  });
});
