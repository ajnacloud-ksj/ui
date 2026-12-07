/**
 * The sign-in contract with the SDK's sign-in routes (gap G-1 of the 2026-12-03 cloud and kit
 * audit). contract/signin_contract.json is a BYTE COPY of ajna-cloud-sdk
 * contracts/signin_contract.json, which the SDK makes from its handler source and its real
 * GET /v1/auth/config answers. scripts/check-signin-contract.mjs checks the copy.
 *
 * Every code the routes can answer must reach the page as a code it knows (never the
 * "not available" fallback), and every real config answer must pass the page's strict parse.
 * Today's bug: the steps' csrf_failed was shown as "not available" (ui #15).
 */
import { describe, expect, it, vi } from "vitest";

import contract from "./contract/signin_contract.json";
import { type ConfigPins, httpStepsClient, parseAuthConfig } from "./http";
import { STEP_ERROR_CODES } from "./machine";
import { refusalFromError } from "./sign-in-page";

const KNOWN: ReadonlySet<string> = new Set(STEP_ERROR_CODES);
// The step answers. The SDK's named refusals at the continue (`continue_refusal_codes`, SDK
// #813; earlier `host_refusal_codes`) reach the page as `?error=`, checked below.
const CODES: readonly string[] = contract.answer_codes;

async function pageCode(code: string, status: number): Promise<string> {
  const fetchImpl = vi.fn(
    async () =>
      new Response(JSON.stringify({ code, message: "m" }), {
        status,
        headers: { "Content-Type": "application/json" },
      }),
  );
  const reply = await httpStepsClient(
    { doorZone: "example.test" },
    fetchImpl,
  ).post("password", { username: "u", password: "p" });
  if (reply.ok) throw new Error("a refusal came back as ok");
  return reply.code;
}

describe("the sign-in contract (ajna-cloud-sdk contracts/signin_contract.json)", () => {
  it("is version 1 and names codes", () => {
    expect(contract.version).toBe(1);
    expect(CODES.length).toBeGreaterThan(5);
  });

  it.each(CODES.map((c) => [c]))(
    "the answer code %s reaches the page as a code it knows",
    async (code) => {
      for (const status of [400, 401, 403, 409, 429, 503]) {
        const seen = await pageCode(code, status);
        expect(KNOWN.has(seen), `${code} (HTTP ${status}) became ${seen}`).toBe(
          true,
        );
        if (code !== "unavailable")
          expect(
            seen,
            `${code} (HTTP ${status}) is shown as "not available"`,
          ).not.toBe("unavailable");
      }
    },
  );

  it.each(contract.continue_refusal_codes.map((c) => [c]))(
    "the continue refusal %s (?error=) is a refusal the page names",
    (code) => {
      expect(refusalFromError(code)).toBe(code);
    },
  );

  const PINS: ConfigPins = {
    logoHosts: ["static.example"],
    doorZone: "example.test",
  };
  it.each(Object.entries(contract.config_examples))(
    "the real config answer %s passes the page's parse",
    (_name, body) => {
      expect(() => parseAuthConfig(body, PINS)).not.toThrow();
    },
  );
});
