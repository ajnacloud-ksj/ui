// @vitest-environment node
// SDK 4.10.0 answers 401 `SIGN_IN_REQUIRED` when a call carries no credential at all. Every
// shared platform client names it (run 13 finding on portal-ui #86) instead of "Unexpected answer".
import { describe, expect, it, vi } from "vitest";

import { accountApi, accountErrorMessage } from "../account/account-api";
import {
  scopeMembersApi,
  scopeMembersErrorMessage,
} from "../members/scoped/scope-api";
import {
  orgSettingsApi,
  orgSettingsErrorMessage,
} from "../org-settings/settings-api";
import { peopleApi, peopleErrorMessage } from "../people/people-api";
import {
  SIGN_IN_ENDED_MESSAGE,
  UNEXPECTED_ANSWER_MESSAGE,
} from "./platform-request";

const ENDED = "Your sign-in has ended. Sign in again.";

function fakeFetch(status: number, body: unknown) {
  return vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(
    async () =>
      new Response(JSON.stringify(body), {
        status,
        headers: { "Content-Type": "application/json" },
      }),
  );
}

type Fetch = ReturnType<typeof fakeFetch>;

const CLIENTS: ReadonlyArray<
  readonly [string, (fetch: Fetch) => Promise<unknown>, (e: unknown) => string]
> = [
  [
    "account",
    (fetch) => accountApi({ env: "dev", apiBase: "/api", fetch }).profile(),
    accountErrorMessage,
  ],
  [
    "scope members",
    (fetch) =>
      scopeMembersApi({ env: "dev", apiBase: "/api", fetch }).members(
        "org:acme",
      ),
    scopeMembersErrorMessage,
  ],
  [
    "org settings",
    (fetch) =>
      orgSettingsApi({ env: "dev", apiBase: "/api", fetch }).settings(
        "org:acme",
      ),
    orgSettingsErrorMessage,
  ],
  [
    "people",
    (fetch) => peopleApi({ apiBase: "/api", tenant: "acme", fetch }).people(),
    peopleErrorMessage,
  ],
];

async function refusal(call: () => Promise<unknown>): Promise<unknown> {
  try {
    await call();
  } catch (error) {
    return error;
  }
  throw new Error("the call did not fail");
}

describe("a 401 SIGN_IN_REQUIRED is named by every shared client", () => {
  it("has one shared sentence", () => {
    expect(SIGN_IN_ENDED_MESSAGE).toBe(ENDED);
  });

  it.each(CLIENTS)("%s: 401 SIGN_IN_REQUIRED", async (_, call, message) => {
    const fetch = fakeFetch(401, {
      error: "Sign in required.",
      code: "SIGN_IN_REQUIRED",
    });
    const error = await refusal(() => call(fetch));
    expect(error).toMatchObject({ code: "sign_in_required", status: 401 });
    expect(message(error)).toBe(ENDED);
  });

  it.each(CLIENTS)(
    "%s: the code must match exactly, on a 401",
    async (_, call, message) => {
      for (const [status, code] of [
        [403, "SIGN_IN_REQUIRED"],
        [401, "sign_in_required"],
        [401, "SIGN_IN_REQUIRED "],
        [401, "UNAUTHENTICATED"],
      ] as const) {
        const error = await refusal(() => call(fakeFetch(status, { code })));
        expect(error).toMatchObject({ code: "unexpected", raw: code });
        expect(message(error)).toBe(UNEXPECTED_ANSWER_MESSAGE);
        expect(message(error)).not.toContain(code);
      }
    },
  );
});
