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
} from "../../shared/platform-request";
import type { CapabilityMenu, RoleInput } from "./role-contract";
import {
  type AuditPage,
  type InviteInput,
  type Me,
  type Membership,
  type RoleDefinition,
  SCOPE_ENVS,
  SCOPE_ERROR_CODES,
  type ScopeEntry,
  type ScopeEnv,
  type ScopeErrorCode,
  type ScopeId,
} from "./scope-contract";

const KNOWN = new Set<string>(SCOPE_ERROR_CODES);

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
  network: "The platform did not answer. Try again in a few minutes.",
  csrf_missing:
    "Your session is missing its security value. Sign in again, then try the change.",
};

/** The sentence for an error from this client (or any other thrown value). */
export function scopeMembersErrorMessage(error: unknown): string {
  if (error instanceof ScopeMembersError) {
    if (error.code === "unexpected")
      return `Unexpected answer from the platform (${error.raw ?? "no code"}).`;
    return MESSAGES[error.code];
  }
  if (error instanceof Error) return error.message;
  return "Unexpected error.";
}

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
  capabilityMenu(appNs: string): Promise<CapabilityMenu>;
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
  const scopePath = (scope: ScopeId, rest: string) =>
    `${apiBase}/v1/scopes/${encodeURIComponent(scope)}${rest}`;
  const memberPath = (scope: ScopeId, sub: string) =>
    scopePath(scope, `/members/${encodeURIComponent(sub)}`);

  return {
    async scopes(org) {
      const qs = org ? `?${new URLSearchParams({ org }).toString()}` : "";
      const data = await send<{ scopes: ScopeEntry[] }>(
        "GET",
        `${apiBase}/v1/scopes${qs}`,
      );
      return data.scopes;
    },
    me: (scope) => send<Me>("GET", scopePath(scope, "/me")),
    async members(scope) {
      const data = await send<{ members: Membership[] }>(
        "GET",
        scopePath(scope, "/members"),
      );
      return data.members;
    },
    async roles(scope) {
      const data = await send<{ roles: RoleDefinition[] }>(
        "GET",
        scopePath(scope, "/roles"),
      );
      return data.roles;
    },
    audit(scope, cursor) {
      const qs = cursor ? `?${new URLSearchParams({ cursor }).toString()}` : "";
      return send<AuditPage>("GET", scopePath(scope, `/audit${qs}`));
    },
    invite: (scope, input) =>
      send<Membership>("POST", scopePath(scope, "/invites"), input),
    changeRole: (scope, sub, roleName) =>
      send<Membership>("PUT", `${memberPath(scope, sub)}/role`, {
        role_name: roleName,
      }),
    setStatus: (scope, sub, status) =>
      send<Membership>(
        "POST",
        `${memberPath(scope, sub)}/${status === "suspended" ? "suspend" : "resume"}`,
      ),
    remove: (scope, sub) => send<void>("DELETE", memberPath(scope, sub)),
    accept: (scope) =>
      send<Membership>("POST", scopePath(scope, "/invites/accept")),
    async roleVersions(scope, name) {
      const data = await send<{ versions: RoleDefinition[] }>(
        "GET",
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
    capabilityMenu: (appNs) =>
      send<CapabilityMenu>(
        "GET",
        `${apiBase}/v1/apps/${encodeURIComponent(appNs)}/capability-menu`,
      ),
  };
}
