import type { BuildStamp } from "./build-label.js";

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

/**
 * The UI build from VITE_AJNA_BUILD_COMMIT, VITE_AJNA_BUILD_REF and VITE_AJNA_BUILD_TIME.
 * A Vite app's build replaces `import.meta.env` in this module with its own values. Outside Vite
 * (for example, Next.js) it is undefined, and every value is null.
 */
export function readBuildEnv(): BuildStamp {
  const env = (import.meta as ImportMeta & { env?: Record<string, unknown> })
    .env;
  return {
    commit: text(env?.["VITE_AJNA_BUILD_COMMIT"]),
    ref: text(env?.["VITE_AJNA_BUILD_REF"]),
    time: text(env?.["VITE_AJNA_BUILD_TIME"]),
  };
}
