/**
 * The door a page's host serves, from the cockpit's ONE resolver (GET /v1/public/doors?host=,
 * custom-domain design §4, §9). Its answer is the only source of the tenant, the API base on a
 * custom host, the portal address and the redirect to the chosen address. No answer: no
 * tenant. An unreachable resolver: fail closed (never a guessed tenant). Local dev only: with
 * no cockpit URL, `<tenant>.<app>.localhost` names its tenant (the explicit local mode).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  configureFreshSession,
  resetSessionEnv,
  stubSessionEnv,
} from "./testing/env";

const COCKPIT = "https://cockpit-api.example.test";
const HOST = "app.customer.example";
const ANSWER = {
  org: "ajna",
  app: "myapp",
  env: "dev",
  address: `https://${HOST}`,
  portal_address: "https://ajna.platform.example.test",
};

let session: Map<string, string>;
let fetchMock: ReturnType<typeof vi.fn>;
let reply: () => Response | Promise<Response>;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

function stubPage(hostname: string) {
  vi.stubGlobal("window", {
    location: { hostname, origin: `https://${hostname}` },
  });
}

beforeEach(() => {
  session = new Map();
  vi.stubGlobal("sessionStorage", {
    getItem: (k: string) => session.get(k) ?? null,
    setItem: (k: string, v: string) => void session.set(k, String(v)),
    removeItem: (k: string) => void session.delete(k),
  });
  reply = () => json(ANSWER);
  fetchMock = vi.fn(async () => reply());
  vi.stubGlobal("fetch", fetchMock);
  stubPage(HOST);
  stubSessionEnv("VITE_COCKPIT_API_URL", COCKPIT);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  resetSessionEnv();
});

async function load() {
  vi.resetModules();
  await configureFreshSession();
  return import("./doors");
}

describe("loadDoor", () => {
  it("asks the cockpit for the page's host, without credentials, and keeps the answer", async () => {
    const doors = await load();
    const state = await doors.loadDoor();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${COCKPIT}/v1/public/doors?host=${HOST}`);
    expect(init.credentials).toBe("omit");
    expect(state).toEqual({
      kind: "door",
      door: {
        org: "ajna",
        app: "myapp",
        env: "dev",
        address: `https://${HOST}`,
        portalAddress: "https://ajna.platform.example.test",
      },
    });
    expect(doors.currentDoor()?.org).toBe("ajna");
  });

  it("asks with the canonical host: lower case, no trailing dot", async () => {
    stubPage("App.Customer.Example.");
    const doors = await load();
    await doors.loadDoor();
    expect(fetchMock.mock.calls[0][0]).toBe(
      `${COCKPIT}/v1/public/doors?host=${HOST}`,
    );
  });

  it("a cockpit URL with a trailing slash or /v1 asks the same route once", async () => {
    stubSessionEnv("VITE_COCKPIT_API_URL", `${COCKPIT}/v1/`);
    const doors = await load();
    await doors.loadDoor();
    expect(fetchMock.mock.calls[0][0]).toBe(
      `${COCKPIT}/v1/public/doors?host=${HOST}`,
    );
  });

  it("a 404 is no door: no tenant, and the miss is not kept", async () => {
    reply = () => json({ code: "no_door" }, 404);
    const doors = await load();
    expect(await doors.loadDoor()).toEqual({ kind: "none" });
    expect(doors.currentDoor()).toBeNull();
    expect([...session.keys()]).toEqual([]);
  });

  it.each([
    ["a 503", () => json({ code: "unavailable" }, 503)],
    ["a 429", () => json({ code: "rate_limited" }, 429)],
    ["a 500", () => json({}, 500)],
    ["no answer", () => Promise.reject(new TypeError("network"))],
  ])("%s is unavailable: fail closed, no tenant", async (_name, r) => {
    reply = r;
    const doors = await load();
    expect(await doors.loadDoor()).toEqual({ kind: "unavailable" });
    expect(doors.currentDoor()).toBeNull();
  });

  it.each([
    ["a missing field", { ...ANSWER, portal_address: undefined }],
    ["an extra field", { ...ANSWER, id: "dom_x" }],
    ["a non-string field", { ...ANSWER, org: 7 }],
    ["an org that is not a DNS label", { ...ANSWER, org: "Ajna Org" }],
    ["an http address", { ...ANSWER, address: `http://${HOST}` }],
    ["an address with a path", { ...ANSWER, address: `https://${HOST}/x` }],
    [
      "a portal address with userinfo",
      { ...ANSWER, portal_address: "https://u:p@ajna.platform.example.test" },
    ],
    ["not an object", ["ajna"]],
  ])("an answer with %s is refused as unavailable", async (_name, body) => {
    reply = () => json(body);
    const doors = await load();
    expect(await doors.loadDoor()).toEqual({ kind: "unavailable" });
  });

  it("a kept answer is used for its own host for 60 s, then asked again", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-15T12:00:00Z"));
    let doors = await load();
    await doors.loadDoor();
    doors = await load();
    await doors.loadDoor();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    vi.setSystemTime(new Date("2026-12-15T12:01:01Z"));
    doors = await load();
    await doors.loadDoor();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("a kept answer for another host is never used", async () => {
    let doors = await load();
    await doors.loadDoor();
    stubPage("acme.myapp.platform.example.test");
    doors = await load();
    await doors.loadDoor();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1][0]).toBe(
      `${COCKPIT}/v1/public/doors?host=acme.myapp.platform.example.test`,
    );
  });

  it("a kept value that does not parse is asked again", async () => {
    session.set("ajna_door", "{not json");
    const doors = await load();
    expect((await doors.loadDoor()).kind).toBe("door");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("before loadDoor the state is unloaded and names no door", async () => {
    const doors = await load();
    expect(doors.currentDoorState()).toEqual({ kind: "unloaded" });
    expect(doors.currentDoor()).toBeNull();
  });
});

describe("the explicit local mode (no cockpit URL)", () => {
  beforeEach(() => stubSessionEnv("VITE_COCKPIT_API_URL", ""));

  it("<tenant>.<app>.localhost names its tenant, with no call", async () => {
    stubPage("acme.myapp.localhost");
    const doors = await load();
    expect(await doors.loadDoor()).toEqual({ kind: "local", org: "acme" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each(["myapp.localhost", "localhost", "-x.myapp.localhost"])(
    "%s names no tenant",
    async (host) => {
      stubPage(host);
      const doors = await load();
      expect(await doors.loadDoor()).toEqual({ kind: "none" });
    },
  );

  it("a host that is not .localhost names no tenant without a cockpit URL", async () => {
    for (const host of [
      HOST,
      "acme.myapp.example.test",
      "acme.myapp.localhost.evil.test",
    ]) {
      stubPage(host);
      const doors = await load();
      expect(await doors.loadDoor()).toEqual({ kind: "none" });
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("a .localhost host WITH a cockpit URL asks the cockpit (no local guess)", async () => {
    stubSessionEnv("VITE_COCKPIT_API_URL", COCKPIT);
    stubPage("acme.myapp.localhost");
    reply = () => json({ code: "no_door" }, 404);
    const doors = await load();
    expect(await doors.loadDoor()).toEqual({ kind: "none" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("doorRedirectUrl", () => {
  const door = {
    org: "ajna",
    app: "myapp",
    env: "dev",
    address: `https://${HOST}`,
    portalAddress: "https://ajna.platform.example.test",
  };
  const here = (hostname: string, pathname = "/items", search = "?x=1") => ({
    hostname,
    pathname,
    search,
  });

  it("another host goes to the chosen address, same path and query", async () => {
    const doors = await load();
    expect(
      doors.doorRedirectUrl(here("ajna.myapp.platform.example.test"), door),
    ).toBe(`https://${HOST}/items?x=1`);
  });

  it("the chosen address itself stays (case and trailing dot ignored)", async () => {
    const doors = await load();
    expect(
      doors.doorRedirectUrl(here("App.Customer.example."), door),
    ).toBeNull();
  });

  it("an /api path never redirects", async () => {
    const doors = await load();
    expect(
      doors.doorRedirectUrl(
        here("ajna.myapp.platform.example.test", "/api/v1/auth/me"),
        door,
      ),
    ).toBeNull();
  });
});

describe("security review fixes (ui #110)", () => {
  it("M1: a resolver that does not answer in 5 s is unavailable (the page never hangs)", async () => {
    vi.useFakeTimers();
    fetchMock.mockImplementation(
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener("abort", () =>
            reject(new DOMException("aborted", "AbortError")),
          );
        }),
    );
    const doors = await load();
    const pending = doors.loadDoor();
    await vi.advanceTimersByTimeAsync(5000);
    expect(await pending).toEqual({ kind: "unavailable" });
  });

  it("M2: a kept answer is used only as parseDoor rebuilds it (no stored extra field)", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-15T12:00:00Z"));
    session.set(
      "ajna_door",
      JSON.stringify({
        host: HOST,
        at: Date.now(),
        door: {
          org: "ajna",
          app: "myapp",
          env: "dev",
          address: `https://${HOST}`,
          portalAddress: "https://ajna.platform.example.test",
          injected: "x",
        },
      }),
    );
    const doors = await load();
    const state = await doors.loadDoor();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(state).toEqual({
      kind: "door",
      door: {
        org: "ajna",
        app: "myapp",
        env: "dev",
        address: `https://${HOST}`,
        portalAddress: "https://ajna.platform.example.test",
      },
    });
  });

  it.each([
    ["an IPv4 address", "https://10.0.0.1"],
    ["an IPv6 address", "https://[::1]"],
    ["a single-label host", "https://intranet"],
  ])("L2: %s as an address is refused", async (_name, address) => {
    reply = () => json({ ...ANSWER, address });
    const doors = await load();
    expect(await doors.loadDoor()).toEqual({ kind: "unavailable" });
  });

  it.each([
    ["an app that is not a DNS label", { ...ANSWER, app: "My App" }],
    ["an env that is not a DNS label", { ...ANSWER, env: "dev/../x" }],
  ])("L1: %s is refused", async (_name, body) => {
    reply = () => json(body);
    const doors = await load();
    expect(await doors.loadDoor()).toEqual({ kind: "unavailable" });
  });

  it("L3: an IPv6 page host keeps its brackets and asks for it whole", async () => {
    stubPage("[::1]");
    const doors = await load();
    expect(doors.canonicalHost("[::1]")).toBe("[::1]");
    expect(doors.canonicalHost("Acme.Example.Test:8443")).toBe(
      "acme.example.test",
    );
  });

  it("L4: no cockpit URL outside .localhost says so once, naming VITE_COCKPIT_API_URL", async () => {
    stubSessionEnv("VITE_COCKPIT_API_URL", "");
    const error = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const doors = await load();
    expect(await doors.loadDoor()).toEqual({ kind: "none" });
    await doors.loadDoor();
    expect(error).toHaveBeenCalledTimes(1);
    expect(String(error.mock.calls[0][0])).toMatch(/VITE_COCKPIT_API_URL/);
    error.mockRestore();
  });

  it("L4: local dev on .localhost without a cockpit URL logs nothing", async () => {
    stubSessionEnv("VITE_COCKPIT_API_URL", "");
    stubPage("acme.myapp.localhost");
    const error = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const doors = await load();
    await doors.loadDoor();
    expect(error).not.toHaveBeenCalled();
    error.mockRestore();
  });
});
