// @vitest-environment node
import { describe, expect, it } from "vitest";

import {
  forbiddenMessage,
  hasCapability,
  PLATFORM_CAPABILITY_SUBJECTS,
} from "./index";

const TAIL = ". Ask an admin of your organisation if you need it.";

describe("hasCapability", () => {
  it("holds a capability that is in the set", () => {
    expect(hasCapability(["scope.read", "audit.read"], "audit.read")).toBe(
      true,
    );
  });

  it("holds nothing for an absent set (no fallback)", () => {
    expect(hasCapability(null, "scope.read")).toBe(false);
    expect(hasCapability(undefined, "scope.read")).toBe(false);
    expect(hasCapability([], "scope.read")).toBe(false);
  });

  it("does not match a capability that is not in the set", () => {
    expect(hasCapability(["scope.read"], "data.write")).toBe(false);
    expect(hasCapability(["app.items.write"], "app.items")).toBe(false);
  });

  it("holds nothing when the set is not an array", () => {
    const notArrays: unknown[] = ["scope.read", { 0: "scope.read" }, 1, true];
    for (const value of notArrays) {
      expect(hasCapability(value as readonly string[], "scope.read")).toBe(
        false,
      );
    }
  });

  it("does not take a prototype key as a held capability", () => {
    expect(hasCapability([], "constructor")).toBe(false);
    expect(hasCapability(["scope.read"], "toString")).toBe(false);
  });
});

describe("forbiddenMessage", () => {
  it("names what a platform capability reaches", () => {
    expect(forbiddenMessage("audit.read")).toBe(
      `You don't have access to the activity history${TAIL}`,
    );
    expect(forbiddenMessage("scope.delete")).toBe(
      `You don't have access to deleting this organisation's data${TAIL}`,
    );
    expect(forbiddenMessage("members.read")).toBe(
      `You don't have access to the member list${TAIL}`,
    );
  });

  it("names an app capability from the app's own subjects", () => {
    const app = { "app.items.write": "changing items" };
    expect(forbiddenMessage("app.items.write", app)).toBe(
      `You don't have access to changing items${TAIL}`,
    );
  });

  it("keeps the platform wording when an app names a platform capability", () => {
    const app = { "audit.read": "the audit log" };
    expect(forbiddenMessage("audit.read", app)).toBe(
      `You don't have access to the activity history${TAIL}`,
    );
  });

  it("says 'this action' for an unknown or absent capability", () => {
    const generic = `You don't have access to this action${TAIL}`;
    for (const value of [
      "app.unknown",
      "",
      null,
      undefined,
      42,
      {},
      ["audit.read"],
    ]) {
      expect(forbiddenMessage(value)).toBe(generic);
    }
  });

  it("never matches a prototype key", () => {
    const generic = `You don't have access to this action${TAIL}`;
    for (const key of [
      "constructor",
      "toString",
      "__proto__",
      "hasOwnProperty",
    ]) {
      expect(forbiddenMessage(key)).toBe(generic);
      expect(forbiddenMessage(key, {})).toBe(generic);
    }
  });

  it("never shows a server string that is not a known capability", () => {
    const text = forbiddenMessage("<img src=x onerror=alert(1)>");
    expect(text).not.toContain("<img");
  });

  it("ignores app subjects that are not text", () => {
    const app = { "app.items.write": 5 } as unknown as Record<string, string>;
    expect(forbiddenMessage("app.items.write", app)).toBe(
      `You don't have access to this action${TAIL}`,
    );
  });
});

describe("PLATFORM_CAPABILITY_SUBJECTS", () => {
  it("covers the platform capabilities the apps name, and only those", () => {
    expect(Object.keys(PLATFORM_CAPABILITY_SUBJECTS).sort()).toEqual([
      "audit.read",
      "data.export",
      "data.import",
      "data.write",
      "members.read",
      "scope.delete",
      "scope.read",
      "settings.write",
    ]);
    expect(Object.isFrozen(PLATFORM_CAPABILITY_SUBJECTS)).toBe(true);
  });
});
