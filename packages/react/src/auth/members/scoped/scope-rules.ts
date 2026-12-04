/**
 * The pure rules of the scope Members screen. Nothing falls back: an unknown scope, role or
 * status is a ScopeContractError (the screen shows it), never a guessed default.
 */
import {
  BASE_ROLES,
  type BaseRole,
  type Capability,
  type Me,
  MEMBER_STATUSES,
  type Membership,
  type RoleDefinition,
  type ScopeEntry,
  type ScopeId,
  type ScopeKind,
} from "./scope-contract";

export class ScopeContractError extends Error {
  readonly code: "unknown_scope" | "unknown_role";

  constructor(code: "unknown_scope" | "unknown_role", message: string) {
    super(message);
    this.name = "ScopeContractError";
    this.code = code;
  }
}

const SLUG = /^[a-z0-9][a-z0-9-]{0,62}$/;
const APP_PART = /^[a-z0-9][a-z0-9_-]{0,62}$/;

/** Checks a scope id received from the API. It never builds one. */
export function checkScope(raw: ScopeId): ScopeKind {
  if (raw === "platform") return "platform";
  const parts = raw.split(":");
  if (parts[0] === "org" && parts.length === 2 && SLUG.test(parts[1]))
    return "org";
  if (
    parts[0] === "app" &&
    parts.length === 3 &&
    SLUG.test(parts[1]) &&
    APP_PART.test(parts[2])
  )
    return "app";
  throw new ScopeContractError(
    "unknown_scope",
    `"${raw}" is not a scope (platform, org:<org>, app:<org>:<app>).`,
  );
}

/** Where a host places the screen. The scope id itself always comes from the API. */
export type ScopePlace =
  | { kind: "platform" }
  | { kind: "org"; org: string }
  | { kind: "app"; org: string; app: string };

/** The listed scope for a place, or undefined: an app is found by its NAME. */
export function pickScope(
  scopes: readonly ScopeEntry[],
  place: ScopePlace,
): ScopeEntry | undefined {
  return scopes.find(
    (s) =>
      s.kind === place.kind &&
      (place.kind !== "app" || s.app_name === place.app),
  );
}

export function roleRank(base: BaseRole): number {
  const rank = BASE_ROLES.indexOf(base);
  if (rank < 0)
    throw new ScopeContractError(
      "unknown_role",
      `"${String(base)}" is not a base role.`,
    );
  return rank;
}

/** The roles an actor may give: never above their own base role (the API refuses it too). */
export function assignableRoles(
  actorBase: BaseRole,
  roles: readonly RoleDefinition[],
): RoleDefinition[] {
  const ceiling = roleRank(actorBase);
  return roles.filter((r) => roleRank(r.base) <= ceiling);
}

/** The least of the given roles: what a form preselects (least privilege). */
export function leastRole(
  roles: readonly RoleDefinition[],
): RoleDefinition | undefined {
  return [...roles].sort((a, b) => roleRank(a.base) - roleRank(b.base))[0];
}

/** True only when this scope's answer lists the capability; never a role-name test. */
export function can(
  me: Me | null | undefined,
  capability: Capability,
): boolean {
  return !!me && me.capabilities.includes(capability);
}

export interface MemberProblem {
  sub: string;
  problem: "unknown_role" | "unknown_status";
  value: string;
}

/** Every member whose role or status the contract does not know: shown, never guessed. */
export function validateMembers(
  members: readonly Membership[],
  roles: readonly RoleDefinition[],
): MemberProblem[] {
  const known = new Set(roles.map((r) => r.name));
  const statuses = new Set<string>(MEMBER_STATUSES);
  return members.flatMap((m): MemberProblem[] => {
    if (!statuses.has(m.status))
      return [
        { sub: m.sub, problem: "unknown_status", value: String(m.status) },
      ];
    if (!known.has(m.role_name))
      return [{ sub: m.sub, problem: "unknown_role", value: m.role_name }];
    return [];
  });
}

/** True while the actor's sign-in is fresh enough for an admin change. */
export function stepUpFresh(
  me: Me | null | undefined,
  nowSeconds: number,
): boolean {
  return !!me?.step_up_until && nowSeconds < me.step_up_until;
}
