/**
 * The scope membership API's shapes (roles and membership, contract §14 and §14a). One screen
 * serves every scope: the platform, an org, or one app in an org. The backend builds every
 * scope id; a host reads them from `GET /v1/scopes` and passes them through unchanged.
 */

/** `platform`, `org:<org>` or `app:<org>:<app>`, exactly as `GET /v1/scopes` gave it. */
export type ScopeId = string;

export type ScopeKind = "platform" | "org" | "app";

/** One entry of `GET /v1/scopes?org=<org>`. The platform is listed only for an operator. */
export interface ScopeEntry {
  scope: ScopeId;
  kind: ScopeKind;
  label: string;
  /** For an app: the app's name, which can differ from the id's last part. */
  app_name?: string;
  /** On the org entry: the org-wide reads the cockpit offers ("people", "activity"). The
   *  screen shows every app at once only when "people" is here; else one scope at a time. */
  offers?: readonly string[];
}

/** The four base roles, least first. Each holds every capability of the roles before it. */
export const BASE_ROLES = ["viewer", "member", "admin", "owner"] as const;
export type BaseRole = (typeof BASE_ROLES)[number];

/** A capability name, for example `members.invite` or `app.orders.write`. */
export type Capability = string;

export interface RoleDefinition {
  scope: ScopeId;
  name: string;
  base: BaseRole;
  capabilities: Capability[];
  version: number;
  updated_by: string;
  updated_at: string;
  /** The role's words for a person, when the server gives them. */
  label?: string;
  /** Where the role is given: this page, the Developers page or the owner's own flow. Only a
   *  cell with several roles per person says it. */
  assign_via?: "members" | "roster" | "owner";
  /** True for a built-in role: it cannot be changed. */
  read_only?: boolean;
  /** Everything the role allows, its base included. */
  effective_capabilities?: Capability[];
}

/** One role a person holds in a scope. `origin`: "direct", "org" (inherited) or "group:<id>". */
export interface HeldRole {
  role: string;
  origin: string;
}

export interface RoleDelta {
  op: "assign" | "unassign";
  role: string;
}

/** `POST …/members/{sub}/changes`. `confirm_lower`: the person confirmed lowering their own. */
export interface MemberRoleChanges {
  changes: RoleDelta[];
  confirm_lower?: boolean;
}

export const MEMBER_STATUSES = ["invited", "active", "suspended"] as const;
export type MemberStatus = (typeof MEMBER_STATUSES)[number];

export interface Membership {
  scope: ScopeId;
  sub: string;
  email: string;
  /** The person's name from the directory, when the members read gives one. */
  name?: string;
  /** The primary role, for display: with several roles, `roles` says what the person holds. */
  role_name: string;
  roles?: HeldRole[];
  status: MemberStatus;
  granted_by: string;
  granted_at: string;
  /** Epoch seconds (the cockpit contract's integer), only on an invited record. */
  invite_expires_at?: number;
  /** "org_owner" when the platform added this app record because the person owns the org.
   *  Only from the record: the screen never guesses it. */
  added?: "org_owner" | null;
}

/** `GET /v1/scopes/{scope}/me`: what the signed-in person can do here. */
export interface Me {
  scope: ScopeId;
  role_name: string;
  capabilities: Capability[];
  /** Epoch seconds. Admin changes need a sign-in newer than this window. */
  step_up_until?: number;
  /** The caller's own id, when the cockpit's /me gives it: the screen marks their row "(you)". */
  sub?: string;
}

/** What a host already knows of one scope's /me in this page load: the answer, or the refusal
 *  it got (e.g. an app-only person's org /me), so the screen does not ask again. */
export type KnownAnswer = Me | { scope: ScopeId; refused: unknown };

export interface AuditEntry {
  at: string;
  actor: string;
  action: string;
  scope: ScopeId;
  target?: string;
  /** The actor's and the target person's email, when the cockpit adds them (its people read
   *  shape): the name for a person who is not on this scope's list. */
  actor_email?: string;
  target_email?: string;
  /** The actor's and the target person's name from the directory, when the cockpit adds them. */
  actor_name?: string;
  target_name?: string;
  /** The record before and after the change, as the cockpit wrote them (absent when none). */
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
}

export interface AuditPage {
  entries: AuditEntry[];
  next?: string;
}

export interface InviteInput {
  email: string;
  role_name: string;
  expires_in_days: number;
}

/** The invite expiry, in days. The dialog preselects `default` and always sends it explicitly. */
export const INVITE_DAYS = { min: 1, max: 14, default: 7 } as const;

/** Every error code the scope API answers. */
export const SCOPE_ERROR_CODES = [
  "reauth",
  "forbidden",
  "version_conflict",
  "unknown_role",
  "unknown_capability",
  "unknown_scope",
  "above_own_role",
  "last_owner",
  "invite_exists",
  "not_member",
  "invite_expired",
  "already_member",
  "base_role_read_only",
  "unknown_env",
  "env_mismatch",
  // 403 on a gated route when the caller holds NO active grant in the scope (an app with no
  // active install, a non-member). /me never answers it: there it stays 404 not_member.
  "scope_not_open",
  // 503 when a store the cockpit needs (memberships, directory, registry, audit) cannot answer:
  // an outage, worth a retry, never a refusal.
  "membership_unavailable",
] as const;
export type ScopeErrorCode = (typeof SCOPE_ERROR_CODES)[number];

/** The refusals of a person's role set (POST …/members/{sub}/changes). */
export const ROLE_SET_ERROR_CODES = [
  "last_role",
  "inherited_role",
  "too_many_roles",
  "role_not_assignable_here",
  "role_requires_verified_email",
  "target_above_actor",
  "outside_authority",
  "membership_write_race",
  "cell_single_role_only",
  "developer_dev_cell_only",
  "cannot_edit_self",
  "cannot_remove_self",
  "owner_role_kept",
  "confirm_lower_own_access",
] as const;
export type RoleSetErrorCode = (typeof ROLE_SET_ERROR_CODES)[number];

/**
 * The codes of the portal's (or an app's) relay to the cockpit (ajna-cloud-sdk
 * handlers/scope_relay.py): unreachable = no answer from the cockpit in time (the change may
 * have been done); unavailable = the relay is not configured; bad_answer = no JSON from the
 * cockpit.
 */
export const SCOPE_RELAY_CODES = [
  "scope_relay_unreachable",
  "scope_relay_unavailable",
  "scope_relay_bad_answer",
] as const;
export type ScopeRelayCode = (typeof SCOPE_RELAY_CODES)[number];

/**
 * The env a cockpit scope route acts on. Every `/v1/scopes…` route and the capability menu take
 * it as the query `?env=` (else 400 `unknown_env`); the host decides it (the cockpit's DEV/PROD
 * switch, the env a portal or app is deployed in). There is no default.
 */
export const SCOPE_ENVS = ["dev", "prod"] as const;
export type ScopeEnv = (typeof SCOPE_ENVS)[number];
