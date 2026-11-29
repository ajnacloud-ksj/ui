// @vitest-environment node
/**
 * member_actions (ajna-cloud-sdk 4.10.0): h3, legacy and error, and the ONE place that chooses
 * the verb. The union of the app UIs' cases.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it, vi } from "vitest";

import {
  LEGACY_REMOVAL_CONDITION,
  MEMBER_ACTIONS_UNAVAILABLE_MESSAGE,
  memberActionsMode,
  MemberActionsUnavailableError,
  setMemberAccess,
} from "./member-actions";
import { type MembersApi, MembersError } from "./members-api";

function fakeApi(): MembersApi {
  const ok = vi.fn(async () => ({}));
  return {
    list: ok,
    capabilities: ok,
    invite: ok,
    changeRole: ok,
    suspend: vi.fn(async () => ({ status: "suspended" as const })),
    restore: vi.fn(async () => ({ status: "active" as const })),
    lock: vi.fn(async () => ({})),
    unlock: vi.fn(async () => ({})),
    remove: ok,
    resend: ok,
    cancelInvite: ok,
    resetPassword: ok,
    temporaryPassword: ok,
  } as unknown as MembersApi;
}

describe("memberActionsMode", () => {
  it.each([
    ["h3", { member_actions: "h3" }, "h3"],
    ["legacy", { member_actions: "legacy" }, "legacy"],
    ["h3 in a {data} envelope", { data: { member_actions: "h3" } }, "h3"],
    [
      "legacy in a {data} envelope",
      { success: true, data: { member_actions: "legacy" } },
      "legacy",
    ],
  ])("reads %s", (_, body, mode) => {
    expect(memberActionsMode(body)).toBe(mode);
  });

  it.each([
    ["a missing value", { can_manage: true }],
    ["an unknown value", { member_actions: "h4" }],
    ["another case", { member_actions: "H3" }],
    ["a non-string value", { member_actions: 3 }],
    ["an empty value", { member_actions: "" }],
    ["no body", null],
    ["a string body", "h3"],
  ])("refuses %s, with the message the page shows", (_, body) => {
    expect(() => memberActionsMode(body)).toThrow(
      MemberActionsUnavailableError,
    );
    expect(() => memberActionsMode(body)).toThrow(
      MEMBER_ACTIONS_UNAVAILABLE_MESSAGE,
    );
  });
});

describe("setMemberAccess: h3", () => {
  it("disables with suspend and the reason (trimmed), with the caller's idempotency key", async () => {
    const api = fakeApi();
    await setMemberAccess(api, "h3", "s-1", false, {
      reason: "  Left the team ",
      idempotencyKey: "k",
    });
    expect(api.suspend).toHaveBeenCalledWith("s-1", "Left the team", {
      idempotencyKey: "k",
    });
    expect(api.lock).not.toHaveBeenCalled();
  });

  it("enables with restore, passing a role only when given", async () => {
    const api = fakeApi();
    await setMemberAccess(api, "h3", "s-1", true, { idempotencyKey: "k" });
    expect(api.restore).toHaveBeenCalledWith("s-1", undefined, {
      idempotencyKey: "k",
    });
    await setMemberAccess(api, "h3", "s-1", true, { role: "admin" });
    expect(api.restore).toHaveBeenLastCalledWith("s-1", "admin", {});
    expect(api.unlock).not.toHaveBeenCalled();
  });

  it.each([
    ["no reason", undefined],
    ["an empty reason", ""],
    ["only spaces", "   "],
    ["over 200 characters", "x".repeat(201)],
  ])(
    "refuses %s with reason_required, and sends nothing",
    async (_, reason) => {
      const api = fakeApi();
      await expect(
        setMemberAccess(api, "h3", "s-1", false, { reason }),
      ).rejects.toMatchObject({
        code: "reason_required",
      });
      await expect(
        setMemberAccess(api, "h3", "s-1", false, { reason }),
      ).rejects.toBeInstanceOf(MembersError);
      expect(api.suspend).not.toHaveBeenCalled();
    },
  );

  it("accepts a reason of exactly 200 characters", async () => {
    const api = fakeApi();
    await setMemberAccess(api, "h3", "s-1", false, { reason: "x".repeat(200) });
    expect(api.suspend).toHaveBeenCalledTimes(1);
  });
});

describe("setMemberAccess: legacy", () => {
  it("disables with lock and enables with unlock; a reason or role is not sent", async () => {
    const api = fakeApi();
    await setMemberAccess(api, "legacy", "s-1", false, {
      reason: "Left",
      idempotencyKey: "k",
    });
    expect(api.lock).toHaveBeenCalledWith("s-1", { idempotencyKey: "k" });
    await setMemberAccess(api, "legacy", "s-1", true, { role: "admin" });
    expect(api.unlock).toHaveBeenCalledWith("s-1", {});
    expect(api.suspend).not.toHaveBeenCalled();
    expect(api.restore).not.toHaveBeenCalled();
  });

  it("documents its removal condition next to the branch", () => {
    expect(LEGACY_REMOVAL_CONDITION).toBe(
      "every stack runs the cockpit membership adapter",
    );
    const source = readFileSync(
      fileURLToPath(new URL("./member-actions.ts", import.meta.url)),
      "utf8",
    );
    const branch = source.indexOf("if (mode === MEMBER_ACTIONS_LEGACY)");
    expect(branch).toBeGreaterThan(0);
    expect(source.slice(branch, branch + 300)).toContain(
      "LEGACY_REMOVAL_CONDITION",
    );
  });
});

describe("setMemberAccess: an unknown mode", () => {
  it("rejects with MemberActionsUnavailableError and sends nothing", async () => {
    const api = fakeApi();
    await expect(
      setMemberAccess(api, "h4" as never, "s-1", false, { reason: "x" }),
    ).rejects.toBeInstanceOf(MemberActionsUnavailableError);
    expect(api.suspend).not.toHaveBeenCalled();
    expect(api.lock).not.toHaveBeenCalled();
  });
});
