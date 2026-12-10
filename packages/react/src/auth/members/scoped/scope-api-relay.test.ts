/**
 * A cold cockpit: the first scope call can take 10–12 s, and the portal's relay gives up at 10 s
 * with 502 `scope_relay_unreachable` (the change itself often went through). A READ is tried ONE
 * more time after a short wait; a WRITE is never tried again. No person reads a raw code.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  isSlowAnswer,
  SCOPE_READ_RETRY_WAIT_MS,
  scopeMembersApi,
  ScopeMembersError,
  scopeMembersErrorMessage,
  SLOW_CHANGE_MESSAGE,
} from "./scope-api";

type Answer = { status: number; body: unknown } | "no answer";

const json = (status: number, body: unknown): Answer => ({ status, body });
const UNREACHABLE = json(502, {
  code: "scope_relay_unreachable",
  error: "Members and roles are unavailable right now.",
});

/** A fetch that gives the answers in order (the last one again after that). */
function answers(...list: Answer[]) {
  let i = 0;
  return vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(
    async () => {
      const next = list[Math.min(i, list.length - 1)];
      i += 1;
      if (next === "no answer") throw new TypeError("Failed to fetch");
      return new Response(JSON.stringify(next.body), {
        status: next.status,
        headers: { "Content-Type": "application/json" },
      });
    },
  );
}

const client = (fetch: ReturnType<typeof answers>) =>
  scopeMembersApi({ env: "dev", apiBase: "", fetch, csrf: () => "c1" });

/** Settle a call that waits on the retry timer; the error, if any, is returned. */
async function settle<T>(call: Promise<T>): Promise<T | unknown> {
  const caught = call.catch((e: unknown) => e);
  await vi.advanceTimersByTimeAsync(SCOPE_READ_RETRY_WAIT_MS);
  return caught;
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("a read that the relay could not finish is tried once more", () => {
  it.each([
    ["scope_relay_unreachable", UNREACHABLE],
    ["no answer", "no answer" as const],
  ])("%s, then an answer: one result, two calls", async (_, first) => {
    const fetch = answers(first, json(200, { members: [] }));
    const result = await settle(client(fetch).members("org:acme"));
    expect(result).toEqual([]);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("waits before the second try, and not before that", async () => {
    const fetch = answers(UNREACHABLE, json(200, { roles: [] }));
    const call = client(fetch).roles("org:acme");
    await vi.advanceTimersByTimeAsync(SCOPE_READ_RETRY_WAIT_MS - 1);
    expect(fetch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    await call;
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("a second failure is the error, with no third try", async () => {
    const fetch = answers(UNREACHABLE, UNREACHABLE, json(200, {}));
    const error = await settle(client(fetch).me("org:acme"));
    expect(error).toMatchObject({
      code: "scope_relay_unreachable",
      status: 502,
    });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("every read does it: scopes, me, members, roles, audit, versions, menu", async () => {
    const reads: Array<(api: ReturnType<typeof client>) => Promise<unknown>> = [
      (api) => api.scopes("acme"),
      (api) => api.me("org:acme"),
      (api) => api.members("org:acme"),
      (api) => api.roles("org:acme"),
      (api) => api.audit("org:acme"),
      (api) => api.roleVersions("org:acme", "viewer"),
      (api) => api.capabilityMenu("acme_plantmanager", "acme"),
    ];
    for (const read of reads) {
      const fetch = answers(
        UNREACHABLE,
        json(200, { scopes: [], members: [], roles: [], versions: [] }),
      );
      await settle(read(client(fetch)));
      expect(fetch).toHaveBeenCalledTimes(2);
    }
  });

  it.each([
    ["scope_relay_bad_answer", json(502, { code: "scope_relay_bad_answer" })],
    ["scope_relay_unavailable", json(503, { code: "scope_relay_unavailable" })],
    ["a 4xx", json(403, { code: "forbidden" })],
    ["another 5xx", json(500, { code: "kaboom" })],
    ["a 504 with no code", json(504, null)],
  ])("is NOT tried again on %s", async (_, first) => {
    const fetch = answers(first, json(200, { members: [] }));
    const error = await settle(client(fetch).members("org:acme"));
    expect(error).toBeInstanceOf(ScopeMembersError);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

type Write = (api: ReturnType<typeof client>) => Promise<unknown>;

describe("a change is never tried again", () => {
  it.each<[string, Write]>([
    [
      "invite",
      (api: ReturnType<typeof client>) =>
        api.invite("org:acme", {
          email: "new@example.test",
          role_name: "viewer",
          expires_in_days: 7,
        }),
    ],
    ["accept", (api: ReturnType<typeof client>) => api.accept("app:acme:pm")],
    [
      "changeRole",
      (api: ReturnType<typeof client>) =>
        api.changeRole("org:acme", "s1", "admin"),
    ],
    [
      "setStatus",
      (api: ReturnType<typeof client>) =>
        api.setStatus("org:acme", "s1", "suspended"),
    ],
    [
      "remove",
      (api: ReturnType<typeof client>) => api.remove("org:acme", "s1"),
    ],
    [
      "putRole",
      (api: ReturnType<typeof client>) =>
        api.putRole("org:acme", "r", {
          base: "viewer",
          capabilities: [],
          expected_version: 0,
        } as never),
    ],
  ])("%s: one call, and the slow answer comes back", async (_, write) => {
    for (const first of [UNREACHABLE, "no answer" as const]) {
      const fetch = answers(first, json(200, {}));
      const error = await settle(write(client(fetch)));
      expect(isSlowAnswer(error)).toBe(true);
      expect(fetch).toHaveBeenCalledTimes(1);
    }
  });
});

describe("the words a person reads", () => {
  it("the three relay codes are known codes, each with a plain sentence", async () => {
    for (const [code, status] of [
      ["scope_relay_unreachable", 502],
      ["scope_relay_unavailable", 503],
      ["scope_relay_bad_answer", 502],
    ] as const) {
      const fetch = answers(json(status, { code }));
      const error = await settle(client(fetch).remove("org:acme", "s1"));
      expect(error).toMatchObject({ code, status });
      const text = scopeMembersErrorMessage(error);
      expect(text).not.toContain(code);
      expect(text).not.toMatch(/scope_relay|unexpected/i);
    }
  });

  it("an answer outside the contract keeps its code on the error, never in the text", async () => {
    const fetch = answers(json(500, { code: "kaboom" }));
    const error = await settle(client(fetch).remove("org:acme", "s1"));
    expect(error).toMatchObject({ code: "unexpected", raw: "kaboom" });
    expect(scopeMembersErrorMessage(error)).not.toContain("kaboom");
    expect(scopeMembersErrorMessage(error)).not.toContain("(");
  });

  it("a slow change says to check the list before trying again", () => {
    expect(SLOW_CHANGE_MESSAGE).toBe(
      "This took longer than expected. Check the list below before you try again.",
    );
  });

  it("only no answer and the unreachable relay are a slow answer", () => {
    expect(isSlowAnswer(new ScopeMembersError("network"))).toBe(true);
    expect(
      isSlowAnswer(new ScopeMembersError("scope_relay_unreachable", 502)),
    ).toBe(true);
    for (const code of [
      "scope_relay_bad_answer",
      "scope_relay_unavailable",
      "forbidden",
      "unexpected",
    ] as const)
      expect(isSlowAnswer(new ScopeMembersError(code, 502))).toBe(false);
    expect(isSlowAnswer(new Error("x"))).toBe(false);
  });
});
