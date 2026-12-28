import type { CSSProperties } from "react";

import theme from "@/styles/theme.json";

const LIGHT = 0;
const DARK = 1;

/**
 * A surface that stays light in both themes: each colour token that the dark theme changes is
 * set back to its light value (from theme.json) on the element. A token that is the same in
 * both themes is left alone, so a host's own accent colour still reaches the surface.
 */
export const LIGHT_SCOPE_STYLE: CSSProperties = Object.freeze({
  colorScheme: "light",
  ...Object.fromEntries(
    Object.entries(theme.colors)
      .filter(([, values]) => values[LIGHT] !== values[DARK])
      .map(([name, values]) => [`--ajna-${name}`, values[LIGHT]]),
  ),
});
