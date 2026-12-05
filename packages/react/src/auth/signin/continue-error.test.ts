/**
 * The authorize continue's refusal on the sign-in page (`?error=`, roles E2E rehearsal 3, pm_e2e
 * 3.6/3.7). The SDK's continue route redirects a refused hand-back to `/auth/login?error=<code>`
 * with a code from ITS allow-list (ajna-cloud-sdk signin_host); the page shows that code's named
 * state, never the raw value, and drops it from the address so a reload does not repeat it.
 */
import { describe, expect, it, vi } from "vitest";

import {
  CONTINUE_ERROR_CODES,
  continueErrorFrom,
  takeContinueError,
} from "./continue-error";

describe("continueErrorFrom", () => {
  it.each(CONTINUE_ERROR_CODES.map((c) => [c]))("knows %s", (code) => {
    expect(continueErrorFrom(`?error=${code}`)).toBe(code);
  });

  it("is the SDK's allow-list exactly (a new code is added on both sides)", () => {
    expect([...CONTINUE_ERROR_CODES]).toEqual([
      "MEMBERSHIP_SUSPENDED",
      "NOT_A_MEMBER",
      "request_expired",
      "access_denied",
      "request_invalid",
    ]);
  });

  it("answers unknown for any other value, never the value itself", () => {
    expect(continueErrorFrom("?error=<script>")).toBe("unknown");
    expect(continueErrorFrom("?error=membership_suspended")).toBe("unknown");
    expect(continueErrorFrom("?error=")).toBe("unknown");
  });

  it("answers null without an error", () => {
    expect(continueErrorFrom("")).toBeNull();
    expect(continueErrorFrom("?request=req_abcdefghijklmnop")).toBeNull();
  });

  it("reads the error beside a pending request", () => {
    expect(
      continueErrorFrom("?request=req_abcdefghijklmnop&error=NOT_A_MEMBER"),
    ).toBe("NOT_A_MEMBER");
  });
});

function fakeWindow(href: string) {
  const url = new URL(href);
  const replaceState = vi.fn((_s: unknown, _t: string, next: string) => {
    const moved = new URL(next, url);
    url.search = moved.search;
    url.hash = moved.hash;
  });
  const warn = vi.fn();
  return {
    win: {
      location: {
        get search() {
          return url.search;
        },
        get pathname() {
          return url.pathname;
        },
        get hash() {
          return url.hash;
        },
      },
      history: { state: { k: 1 }, replaceState },
      console: { warn },
    },
    url,
    replaceState,
    warn,
  };
}

describe("takeContinueError (on load)", () => {
  it("returns the code and removes ?error= from the address, keeping ?request=", () => {
    const f = fakeWindow(
      "https://acme.example.test/auth/login?request=req_abcdefghijklmnop&error=MEMBERSHIP_SUSPENDED#x",
    );
    expect(takeContinueError(f.win)).toBe("MEMBERSHIP_SUSPENDED");
    expect(f.replaceState).toHaveBeenCalledTimes(1);
    expect(f.url.search).toBe("?request=req_abcdefghijklmnop");
    expect(f.url.hash).toBe("#x");
    expect(f.warn).not.toHaveBeenCalled();
  });

  it("logs an unknown value once, without echoing it, and still removes it", () => {
    const f = fakeWindow("https://acme.example.test/auth/login?error=weird");
    expect(takeContinueError(f.win)).toBe("unknown");
    expect(f.warn).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(f.warn.mock.calls)).not.toContain("weird");
    expect(f.url.search).toBe("");
  });

  it("does nothing without an error", () => {
    const f = fakeWindow(
      "https://acme.example.test/auth/login?request=req_abcdefghijklmnop",
    );
    expect(takeContinueError(f.win)).toBeNull();
    expect(f.replaceState).not.toHaveBeenCalled();
  });
});
