import { describe, expect, it, vi } from "vitest";

import { platformSend } from "./platform-request";

class E extends Error {
  constructor(
    readonly code: string,
    readonly status: number | null,
  ) {
    super(code);
  }
}

function answer(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function sender(
  responses: Response[],
  refresh?: () => Promise<"refreshed" | "refused" | "failed">,
  csrf: () => string | null = () => "c1",
) {
  const fetchImpl = vi.fn(async () => responses.shift() as Response);
  const send = platformSend(
    { apiBase: "/api", fetch: fetchImpl, csrf, refresh },
    new Set(["session_expired", "forbidden"]),
    (code, status) => new E(code, status),
  );
  return { send, fetchImpl };
}

describe("platformSend: one session refresh on 401", () => {
  it("refreshes once and replays the call", async () => {
    const refresh = vi.fn(async () => "refreshed" as const);
    const { send, fetchImpl } = sender(
      [answer(401, { code: "session_expired" }), answer(200, { ok: true })],
      refresh,
    );
    await expect(send("GET", "/api/x")).resolves.toEqual({ ok: true });
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("re-reads the CSRF value for the replayed write (the session rotated)", async () => {
    const values = ["before", "after"];
    const { send, fetchImpl } = sender(
      [answer(401, { code: "session_expired" }), answer(201, { id: "r1" })],
      async () => "refreshed",
      () => values.shift() ?? null,
    );
    await send("POST", "/api/x", { a: 1 });
    const second = fetchImpl.mock.calls[1] as unknown as [string, RequestInit];
    expect(new Headers(second[1].headers).get("X-Ajna-CSRF")).toBe("after");
  });

  it.each(["refused", "failed"] as const)(
    "keeps the 401 when the refresh is %s, and does not replay",
    async (result) => {
      const { send, fetchImpl } = sender(
        [answer(401, { code: "session_expired" })],
        async () => result,
      );
      await expect(send("GET", "/api/x")).rejects.toMatchObject({
        code: "session_expired",
        status: 401,
      });
      expect(fetchImpl).toHaveBeenCalledTimes(1);
    },
  );

  it("refreshes at most once: a second 401 is the answer", async () => {
    const refresh = vi.fn(async () => "refreshed" as const);
    const { send } = sender(
      [
        answer(401, { code: "session_expired" }),
        answer(401, { code: "session_expired" }),
      ],
      refresh,
    );
    await expect(send("GET", "/api/x")).rejects.toMatchObject({ status: 401 });
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("never refreshes a call that carried no credential (SIGN_IN_REQUIRED)", async () => {
    const refresh = vi.fn(async () => "refreshed" as const);
    const { send } = sender(
      [answer(401, { code: "SIGN_IN_REQUIRED" })],
      refresh,
    );
    await expect(send("GET", "/api/x")).rejects.toMatchObject({
      code: "sign_in_required",
    });
    expect(refresh).not.toHaveBeenCalled();
  });

  it("never refreshes another status", async () => {
    const refresh = vi.fn(async () => "refreshed" as const);
    const { send } = sender([answer(403, { code: "forbidden" })], refresh);
    await expect(send("GET", "/api/x")).rejects.toMatchObject({
      code: "forbidden",
    });
    expect(refresh).not.toHaveBeenCalled();
  });

  it("without a refresh option, a 401 is the answer (as before)", async () => {
    const { send, fetchImpl } = sender([
      answer(401, { code: "session_expired" }),
    ]);
    await expect(send("GET", "/api/x")).rejects.toMatchObject({ status: 401 });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("treats a refresh that throws as failed: the typed 401 is kept, no replay", async () => {
    const { send, fetchImpl } = sender(
      [answer(401, { code: "session_expired" })],
      async () => {
        throw new Error("boom");
      },
    );
    await expect(send("GET", "/api/x")).rejects.toMatchObject({
      code: "session_expired",
      status: 401,
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("concurrent 401s on one client share ONE refresh, and both replay", async () => {
    let release: (r: "refreshed") => void = () => {};
    const refresh = vi.fn(
      () => new Promise<"refreshed">((resolve) => (release = resolve)),
    );
    const { send } = sender(
      [
        answer(401, { code: "session_expired" }),
        answer(401, { code: "session_expired" }),
        answer(200, { n: 1 }),
        answer(200, { n: 2 }),
      ],
      refresh,
    );
    const both = Promise.all([send("GET", "/api/a"), send("GET", "/api/b")]);
    await new Promise((r) => setTimeout(r, 0));
    release("refreshed");
    await expect(both).resolves.toHaveLength(2);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("tells the caller what the refresh answered (the session_refresh detail)", async () => {
    const seen: unknown[] = [];
    const fetchImpl = vi.fn(async () =>
      answer(401, { code: "session_expired" }),
    );
    const send = platformSend(
      {
        apiBase: "/api",
        fetch: fetchImpl,
        csrf: () => "c",
        refresh: async () => "failed",
      },
      new Set(["session_expired"]),
      (code, status, raw, detail) => {
        seen.push(detail?.session_refresh);
        return new E(code, status);
      },
    );
    await expect(send("GET", "/api/x")).rejects.toBeInstanceOf(E);
    expect(seen).toEqual(["failed"]);
  });

  it("never lets the server set session_refresh: only the client's own answer counts", async () => {
    const seen: unknown[] = [];
    const fetchImpl = vi.fn(async () =>
      answer(401, { code: "session_expired", session_refresh: "failed" }),
    );
    const send = platformSend(
      { apiBase: "/api", fetch: fetchImpl, csrf: () => "c" },
      new Set(["session_expired"]),
      (code, status, raw, detail) => {
        seen.push(
          detail && "session_refresh" in detail
            ? detail.session_refresh
            : "absent",
        );
        return new E(code, status);
      },
    );
    await expect(send("GET", "/api/x")).rejects.toBeInstanceOf(E);
    expect(seen).toEqual(["absent"]);
  });
});
