import { describe, expect, it } from "vitest";

import { buildLabel, buildsDiffer } from "./build-label";

const SHA = "0123456789abcdef0123456789abcdef01234567";

describe("buildLabel", () => {
  it.each([undefined, null, "", "   "])(
    "returns null when the commit is unknown (%j)",
    (commit) => {
      expect(buildLabel({ commit, ref: "develop" })).toBeNull();
    },
  );

  it("shows the ref and the first seven characters of the commit", () => {
    expect(buildLabel({ commit: SHA, ref: "develop" })).toBe(
      "develop · 0123456",
    );
  });

  it("keeps the -dirty suffix of a local build", () => {
    expect(buildLabel({ commit: `${SHA}-dirty`, ref: "main" })).toBe(
      "main · 0123456-dirty",
    );
  });

  it.each([undefined, null, "", "  "])(
    "shows only the short commit when the ref is unknown (%j)",
    (ref) => {
      expect(buildLabel({ commit: SHA, ref })).toBe("0123456");
    },
  );

  it("ignores the build time", () => {
    expect(
      buildLabel({ commit: SHA, ref: "main", time: "2026-12-21T10:00:00Z" }),
    ).toBe("main · 0123456");
  });
});

describe("buildsDiffer", () => {
  it("is true only when both commits are known and different", () => {
    expect(buildsDiffer(SHA, SHA)).toBe(false);
    expect(buildsDiffer(SHA, `${SHA}-dirty`)).toBe(true);
    expect(buildsDiffer(SHA, "f".repeat(40))).toBe(true);
    expect(buildsDiffer(SHA, null)).toBe(false);
    expect(buildsDiffer("", SHA)).toBe(false);
  });
});
