/**
 * Which member-access verbs a stack serves (ajna-cloud-sdk 4.10.0):
 * `GET /v1/users/me/capabilities` answers `member_actions: "h3" | "legacy"`.
 *
 * - "h3" (the cockpit membership adapter): disable = `POST /v1/users/{u}/suspend {reason}`,
 *   enable = `POST /v1/users/{u}/restore [{role}]`.
 * - "legacy" (the app's own user pool): disable = `POST /v1/users/{u}/lock`, enable =
 *   `POST /v1/users/{u}/unlock`.
 *
 * SDK 4.10.0 always serves the capabilities route, so there is no 404 branch. A failed read, or a
 * missing or unknown value, is never guessed and never retried: the page disables the two
 * actions and shows MEMBER_ACTIONS_UNAVAILABLE_MESSAGE. setMemberAccess() is the ONE place that
 * chooses the verb.
 */
import {
  type MembersApi,
  MembersError,
  type WriteOptions,
} from "./members-api";

export type MemberActionsMode = "h3" | "legacy";

export const MEMBER_ACTIONS_H3: MemberActionsMode = "h3";
export const MEMBER_ACTIONS_LEGACY: MemberActionsMode = "legacy";

/**
 * When the "legacy" branch goes: every stack runs the cockpit membership adapter
 * (AJNA_TENANT_MEMBERSHIP_ADAPTER=cockpit), so every capabilities answer is "h3".
 */
export const LEGACY_REMOVAL_CONDITION =
  "every stack runs the cockpit membership adapter";

/** The SDK's bounds for a suspension reason. */
export const SUSPEND_REASON_MAX = 200;

export const MEMBER_ACTIONS_UNAVAILABLE_MESSAGE =
  "Disable and enable are not available right now: this app could not tell which member " +
  "actions it supports. Reload the page to try again.";

/** Thrown for a capabilities answer with no known `member_actions` value. */
export class MemberActionsUnavailableError extends Error {
  constructor() {
    super(MEMBER_ACTIONS_UNAVAILABLE_MESSAGE);
    this.name = "MemberActionsUnavailableError";
  }
}

/**
 * The `member_actions` of a capabilities answer (bare, or in a `{data}` envelope). Throws
 * MemberActionsUnavailableError for a missing or unknown value.
 */
export function memberActionsMode(body: unknown): MemberActionsMode {
  const record =
    body && typeof body === "object"
      ? (body as { member_actions?: unknown; data?: unknown })
      : {};
  const inner =
    record.data && typeof record.data === "object"
      ? (record.data as { member_actions?: unknown }).member_actions
      : undefined;
  const value = record.member_actions ?? inner;
  if (value === "h3" || value === "legacy") return value;
  throw new MemberActionsUnavailableError();
}

export interface MemberAccessOptions extends WriteOptions {
  /** Required to disable on "h3": 1-200 characters (the SDK's `reason_required` otherwise). */
  reason?: string;
  /** Optional role on an "h3" restore. Never guessed: the server can refuse role_not_declared. */
  role?: string;
}

/**
 * Disable (`enabled` false) or enable a member with the verb `mode` serves. A reason outside
 * 1-200 characters is refused here with the SDK's own `reason_required`, before any request.
 */
export function setMemberAccess(
  api: MembersApi,
  mode: MemberActionsMode,
  sub: string,
  enabled: boolean,
  options: MemberAccessOptions = {},
): Promise<unknown> {
  const { reason, role, ...write } = options;
  if (mode === MEMBER_ACTIONS_H3) {
    if (enabled) return api.restore(sub, role, write);
    const text = (reason ?? "").trim();
    if (!text || text.length > SUSPEND_REASON_MAX) {
      return Promise.reject(new MembersError("reason_required", 400));
    }
    return api.suspend(sub, text, write);
  }
  if (mode === MEMBER_ACTIONS_LEGACY) {
    // LEGACY: remove this branch when every stack runs the cockpit membership adapter
    // (LEGACY_REMOVAL_CONDITION).
    return enabled ? api.unlock(sub, write) : api.lock(sub, write);
  }
  return Promise.reject(new MemberActionsUnavailableError());
}
