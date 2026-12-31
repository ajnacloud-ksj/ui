/**
 * The client for the scope membership routes (`/v1/scopes…`). The host gives the API base and,
 * if it needs one, its own fetch. Every rule lives on the server; this client sends requests
 * and passes the server's error codes through. A code it does not know is named, never mapped.
 */
import {
  type PlatformClientOptions,
  type PlatformFetch,
  platformSend,
  SIGN_IN_ENDED_MESSAGE,
  UNEXPECTED_ANSWER_MESSAGE,
} from "../../shared/platform-request";
import type { CapabilityMenu, RoleInput } from "./role-contract";
import {
  type AuditPage,
  type InviteInput,
  type Me,
  type MemberRoleChanges,
  type Membership,
  ROLE_SET_ERROR_CODES,
  type RoleDefinition,
  type RoleSetErrorCode,
  SCOPE_ENVS,
  SCOPE_ERROR_CODES,
  SCOPE_RELAY_CODES,
  type ScopeEntry,
  type ScopeEnv,
  type ScopeErrorCode,
  type ScopeId,
  type ScopeRelayCode,
} from "./scope-contract";

const KNOWN = new Set<string>([
  ...SCOPE_ERROR_CODES,
  ...ROLE_SET_ERROR_CODES,
  ...SCOPE_RELAY_CODES,
]);

/** The wait before the ONE more try of a read the relay could not finish. */
export const SCOPE_READ_RETRY_WAIT_MS = 1000;

/** What a person reads after a change whose answer did not come back: it may have been done. */
export const SLOW_CHANGE_MESSAGE =
  "This took longer than expected. Check the list below before you try again.";

export class ScopeMembersError extends Error {
  /** A contract code, "network" (no answer) or "unexpected" (an answer outside the contract). */
  readonly code: ScopeClientCode;
  readonly status: number | null;
  /** The server's own code when it is outside the contract (or the HTTP status). */
  readonly raw: string | null;

  constructor(
    code: ScopeClientCode,
    status: number | null = null,
    raw: string | null = null,
  ) {
    super(code);
    this.name = "ScopeMembersError";
    this.code = code;
    this.status = status;
    this.raw = raw;
  }
}

/** Codes the client itself raises: no answer, no CSRF value to send, or an off-contract answer. */
export type ScopeClientCode =
  | ScopeErrorCode
  | RoleSetErrorCode
  | ScopeRelayCode
  | "network"
  | "csrf_missing"
  | "sign_in_required"
  | "unexpected";

const MESSAGES: Record<Exclude<ScopeClientCode, "unexpected">, string> = {
  sign_in_required: SIGN_IN_ENDED_MESSAGE,
  reauth:
    "Sign in again to change members: admin changes need a sign-in from the last hour.",
  forbidden: "You do not have the permission to do this here.",
  version_conflict:
    "Someone else changed this at the same time. Refresh, then try again.",
  unknown_role: "That role is not defined here.",
  unknown_capability: "That capability is not defined here.",
  unknown_scope: "This org or app does not exist, or you cannot open it.",
  scope_not_open: "This org or app does not exist, or you cannot open it.",
  above_own_role: "You cannot give a role above your own.",
  last_owner: "This is the last owner. Make someone else an owner first.",
  invite_exists: "This person already has an open invitation.",
  not_member: "This person is not a member here.",
  invite_expired:
    "This invitation has ended. Ask an admin to invite you again.",
  already_member: "You are already a member here.",
  unknown_env:
    "This page did not say which environment to use. Contact your platform team.",
  env_mismatch: "You are signed in to another environment. Sign in again here.",
  base_role_read_only: "The base roles cannot be changed.",
  membership_unavailable:
    "Members and roles are not available right now. Try again in a few minutes.",
  last_role:
    "A person must keep at least one role here. To end all access, remove the person.",
  inherited_role:
    "This role comes from the organisation. Change it on the organisation's Members page.",
  too_many_roles:
    "This person would hold too many roles here. Take one away first.",
  role_not_assignable_here:
    "One of these roles is not given on this page. Reload the page and choose again.",
  role_requires_verified_email:
    "One of these roles needs a person with a verified email address.",
  target_above_actor:
    "This person has more access here than you, so you cannot change it.",
  outside_authority: "Your roles do not let you change members here.",
  membership_write_race:
    "Someone else changed this person at the same moment, so nothing was changed. Save again.",
  cell_single_role_only: "Here a person holds one role only.",
  developer_dev_cell_only:
    "Developer access exists in a development environment only.",
  cannot_edit_self: "You cannot change your own access here.",
  cannot_remove_self: "You cannot remove yourself here.",
  owner_role_kept: "An owner's roles are not changed here.",
  confirm_lower_own_access:
    "This change lowers your own access. Save again to confirm it.",
  network: "The platform did not answer. Try again in a few minutes.",
  scope_relay_unreachable:
    "The platform took too long to answer. Try again in a few minutes.",
  scope_relay_unavailable:
    "Members and roles are not available on this page. Contact your platform team.",
  scope_relay_bad_answer: UNEXPECTED_ANSWER_MESSAGE,
  csrf_missing:
    "Your session is missing its security value. Sign in again, then try the change.",
};

/** The sentence for an error from this client (or any other thrown value). */
export function scopeMembersErrorMessage(error: unknown): string {
  if (error instanceof ScopeMembersError) {
    if (error.code === "unexpected") return UNEXPECTED_ANSWER_MESSAGE;
    return MESSAGES[error.code];
  }
  if (error instanceof Error) return error.message;
  return "Unexpected error.";
}

/** No answer, or the relay's "no answer from the cockpit in time": the call may have been done.
 *  A read is tried once more; a change is never tried again, and the screen reads the list. */
export function isSlowAnswer(error: unknown): boolean {
  return (
    error instanceof ScopeMembersError &&
    (error.code === "network" || error.code === "scope_relay_unreachable")
  );
}

/** The code for the page's attribute and log: the server's own when off-contract. */
export function scopeMembersErrorCode(error: unknown): string {
  if (error instanceof ScopeMembersError) return error.raw ?? error.code;
  return error instanceof Error ? error.name : "unknown";
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export interface ScopeMembersApi {
  scopes(org?: string): Promise<ScopeEntry[]>;
  me(scope: ScopeId): Promise<Me>;
  members(scope: ScopeId): Promise<Membership[]>;
  roles(scope: ScopeId): Promise<RoleDefinition[]>;
  audit(scope: ScopeId, cursor?: string): Promise<AuditPage>;
  invite(scope: ScopeId, input: InviteInput): Promise<Membership>;
  changeRole(
    scope: ScopeId,
    sub: string,
    roleName: string,
  ): Promise<Membership>;
  /** Several roles per person: ONE change of the roles named; every other role is kept.
   *  `changeRole` replaces them all, so it is used on a one-role cell only. */
  changeRoles(
    scope: ScopeId,
    sub: string,
    input: MemberRoleChanges,
  ): Promise<Membership>;
  setStatus(
    scope: ScopeId,
    sub: string,
    status: "active" | "suspended",
  ): Promise<Membership>;
  remove(scope: ScopeId, sub: string): Promise<void>;
  /** The signed-in person makes THEIR OWN invitation to this scope active (the invite is the
   *  grant: no capability, no step-up). 404 not_member: no open invitation; 410 invite_expired. */
  accept(scope: ScopeId): Promise<Membership>;
  /** Every saved version of one role, newest first as the server gives them. */
  roleVersions(scope: ScopeId, name: string): Promise<RoleDefinition[]>;
  /** Creates (`expected_version` 0) or changes a role; the answer is the new version. */
  putRole(
    scope: ScopeId,
    name: string,
    input: RoleInput,
  ): Promise<RoleDefinition>;
  /** The app's generated capability menu; `appNs` is read from a received app scope id. */
  /** The app's capability menu. The cockpit keys this route by the org (`?org=`), so the
   *  org is required: without it the platform refuses (422 unknown_scope). */
  capabilityMenu(appNs: string, org: string): Promise<CapabilityMenu>;
}

export type ScopeMembersFetch = PlatformFetch;
export interface ScopeMembersApiOptions extends PlatformClientOptions {
  /** The env every call acts on (`?env=`): the host's own, required, no default. */
  env: ScopeEnv;
}

/** The URL with the required `env` query added (after any query the call has). */
export function withEnv(url: string, env: ScopeEnv): string {
  return `${url}${url.includes("?") ? "&" : "?"}${new URLSearchParams({ env }).toString()}`;
}

/** A missing or unknown env stops here, by name: a call without it would be refused anyway. */
export function checkEnv(env: unknown): ScopeEnv {
  if (!(SCOPE_ENVS as readonly unknown[]).includes(env))
    throw new Error(
      `The scope client needs env "dev" or "prod" (got ${JSON.stringify(env)}).`,
    );
  return env as ScopeEnv;
}

/**
 * The host's env, read ONCE from its own public `GET /v1/auth/config` (`env`: the backend's
 * deploy env), for a host that has no other source (an app or the portal; the cockpit has its
 * DEV/PROD switch). A 503 `unknown_env` passes through by name; any other value is refused.
 */
export async function loadScopeEnv(
  options: Pick<ScopeMembersApiOptions, "apiBase" | "fetch">,
): Promise<ScopeEnv> {
  const send = platformSend(
    options,
    KNOWN,
    (code, status, raw) =>
      new ScopeMembersError(code as ScopeClientCode, status, raw),
  );
  const body = await send<Record<string, unknown> | null>(
    "GET",
    `${options.apiBase}/v1/auth/config`,
  );
  const env = body?.env;
  if (!(SCOPE_ENVS as readonly unknown[]).includes(env))
    throw new ScopeMembersError("unexpected", 200, "no env");
  return env as ScopeEnv;
}

export function scopeMembersApi(
  options: ScopeMembersApiOptions,
): ScopeMembersApi {
  const { apiBase } = options;
  const env = checkEnv(options.env);
  const sendRaw = platformSend(
    options,
    KNOWN,
    (code, status, raw) =>
      new ScopeMembersError(code as ScopeClientCode, status, raw),
  );
  // Every scope route and the capability menu take the env (the cockpit's §14a routes).
  const send = <T>(method: string, url: string, body?: unknown) =>
    sendRaw<T>(method, withEnv(url, env), body);
  // A read the relay could not finish is tried ONE more time (a cold cockpit answers on the
  // second call); any other answer, and every change, is never tried again.
  const read = async <T>(url: string): Promise<T> => {
    try {
      return await send<T>("GET", url);
    } catch (error) {
      if (!isSlowAnswer(error)) throw error;
      await sleep(SCOPE_READ_RETRY_WAIT_MS);
      return send<T>("GET", url);
    }
  };
  const scopePath = (scope: ScopeId, rest: string) =>
    `${apiBase}/v1/scopes/${encodeURIComponent(scope)}${rest}`;
  const memberPath = (scope: ScopeId, sub: string) =>
    scopePath(scope, `/members/${encodeURIComponent(sub)}`);

  return {
    async scopes(org) {
      const qs = org ? `?${new URLSearchParams({ org }).toString()}` : "";
      const data = await read<{ scopes: ScopeEntry[] }>(
        `${apiBase}/v1/scopes${qs}`,
      );
      return data.scopes;
    },
    me: (scope) => read<Me>(scopePath(scope, "/me")),
    async members(scope) {
      const data = await read<{ members: Membership[] }>(
        scopePath(scope, "/members"),
      );
      return data.members;
    },
    async roles(scope) {
      const data = await read<{ roles: RoleDefinition[] }>(
        scopePath(scope, "/roles"),
      );
      return data.roles;
    },
    audit(scope, cursor) {
      const qs = cursor ? `?${new URLSearchParams({ cursor }).toString()}` : "";
      return read<AuditPage>(scopePath(scope, `/audit${qs}`));
    },
    invite: (scope, input) =>
      send<Membership>("POST", scopePath(scope, "/invites"), input),
    changeRole: (scope, sub, roleName) =>
      send<Membership>("PUT", `${memberPath(scope, sub)}/role`, {
        role_name: roleName,
      }),
    changeRoles: (scope, sub, input) =>
      send<Membership>("POST", `${memberPath(scope, sub)}/changes`, input),
    setStatus: (scope, sub, status) =>
      send<Membership>(
        "POST",
        `${memberPath(scope, sub)}/${status === "suspended" ? "suspend" : "resume"}`,
      ),
    remove: (scope, sub) => send<void>("DELETE", memberPath(scope, sub)),
    accept: (scope) =>
      send<Membership>("POST", scopePath(scope, "/invites/accept")),
    async roleVersions(scope, name) {
      const data = await read<{ versions: RoleDefinition[] }>(
        scopePath(scope, `/roles/${encodeURIComponent(name)}/versions`),
      );
      return data.versions;
    },
    putRole: (scope, name, input) =>
      send<RoleDefinition>(
        "PUT",
        scopePath(scope, `/roles/${encodeURIComponent(name)}`),
        input,
      ),
    capabilityMenu: (appNs, org) =>
      read<CapabilityMenu>(
        `${apiBase}/v1/apps/${encodeURIComponent(appNs)}/capability-menu?${new URLSearchParams({ org }).toString()}`,
      ),
  };
}
