import { describe, expect, it } from "vitest";

import theme from "@/styles/theme.json";

import { LIGHT_SCOPE_STYLE } from "./light-scope";

const style = LIGHT_SCOPE_STYLE as Record<string, string>;

describe("LIGHT_SCOPE_STYLE", () => {
  it("sets each colour token that the dark theme changes to its light value", () => {
    const changed = Object.entries(theme.colors).filter(
      ([, values]) => values[0] !== values[1],
    );
    expect(changed.length).toBeGreaterThan(0);
    for (const [name, values] of changed) {
      expect(style[`--ajna-${name}`]).toBe(values[0]);
    }
    expect(style.colorScheme).toBe("light");
  });

  it("leaves a token alone when both themes agree, so a host's accent colour stays", () => {
    const same = Object.entries(theme.colors).filter(
      ([, values]) => values[0] === values[1],
    );
    expect(same.map(([name]) => name)).toContain("primary");
    for (const [name] of same) {
      expect(style[`--ajna-${name}`]).toBeUndefined();
    }
  });
});
