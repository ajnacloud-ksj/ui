import { describe, expect, it } from "vitest";

import { ago, initials, inviteEnds } from "./member-time";

const NOW = 1_800_000_000;
const H = 3600;
const D = 24 * H;

describe("member times in words", () => {
  it.each<[number, string]>([
    [30, "just now"],
    [90 * 60, "90 min ago"],
    [3 * H, "3 hours ago"],
    [12 * D, "12 days ago"],
    [6 * 7 * D, "6 weeks ago"],
    [92 * D, "3 months ago"],
  ])("%i seconds ago reads %s", (back, words) => {
    expect(ago(NOW - back, NOW)).toBe(words);
  });

  it.each<[number, string]>([
    [6 * D + H, "Invitation ends in 6 days"],
    [5 * H, "Invitation ends in 5 hours"],
    [-1, "Invitation ended"],
  ])("an invitation %i seconds from now: %s", (ahead, words) => {
    expect(inviteEnds(NOW + ahead, NOW)).toBe(words);
  });

  it.each<[string, unknown]>([
    ["missing", undefined],
    ["not a number (an ISO string)", "2026-12-16T00:00:00Z"],
    ["NaN", Number.NaN],
    ["infinite", Number.POSITIVE_INFINITY],
  ])(
    "an invitation whose expiry is %s has no 'ends' line (never NaN)",
    (_what, expires) => {
      expect(inviteEnds(expires, NOW)).toBeNull();
    },
  );

  it.each<[string, string]>([
    ["Asha Verma", "AV"],
    ["ravi.kumar@acme.example", "RK"],
    ["sam@acme.example", "SA"],
  ])("%s has the initials %s", (label, letters) => {
    expect(initials(label)).toBe(letters);
  });
});
