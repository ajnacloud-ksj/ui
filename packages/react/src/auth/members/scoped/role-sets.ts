/**
 * Several roles per person (the cockpit's multi-role contract). A member row carries `roles`,
 * each with its origin, and the roles list says where each role is given (`assign_via`). A cell
 * with one role per person answers no `assign_via`: there the one-role menu stays. Which rules
 * apply is read from these two answers, so no extra read is made.
 */
import type {
  BaseRole,
  HeldRole,
  Membership,
  RoleDefinition,
  RoleDelta,
  ScopeId,
} from "./scope-contract";
import { assignableRoles, checkScope } from "./scope-rules";

const DIRECT = "direct";
const GIVEN_HERE = "members";

/** The platform always holds one role per person, whatever its roles list says. */
export function severalRoles(
  scope: ScopeId,
  roles: readonly RoleDefinition[],
): boolean {
  return (
    checkScope(scope) !== "platform" &&
    roles.some((r) => r.assign_via !== undefined)
  );
}

/** Every role the person holds here; a row without `roles` holds its one `role_name`. */
export function heldRoles(member: Membership): readonly HeldRole[] {
  return member.roles?.length
    ? member.roles
    : [{ role: member.role_name, origin: DIRECT }];
}

/** The role's words: the server's label, else its name with a capital. */
export function roleLabel(
  roles: readonly RoleDefinition[],
  name: string,
): string {
  const label = roles.find((r) => r.name === name)?.label ?? name;
  return label === name ? name.charAt(0).toUpperCase() + name.slice(1) : label;
}

/** The roles this person may give or take away on this page. */
export function editableRoles(
  actorBase: BaseRole,
  roles: readonly RoleDefinition[],
): RoleDefinition[] {
  return assignableRoles(actorBase, roles).filter(
    (r) => r.assign_via === GIVEN_HERE,
  );
}

/** The roles an invitation may name: those given here and, in an app, its owner role (an
 *  organisation's owner is added in its own flow). */
export function invitableRoles(
  scope: ScopeId,
  actorBase: BaseRole,
  roles: readonly RoleDefinition[],
): RoleDefinition[] {
  const offered = assignableRoles(actorBase, roles);
  if (!severalRoles(scope, roles)) return offered;
  const owner = checkScope(scope) === "app";
  return offered.filter(
    (r) => r.assign_via === GIVEN_HERE || (owner && r.assign_via === "owner"),
  );
}

export interface KeptRole {
  role: string;
  /** Why this page does not change it. */
  why: string;
}

export interface RoleEditor {
  options: readonly RoleDefinition[];
  /** The options the person holds directly: the boxes checked at the start. */
  start: ReadonlySet<string>;
  /** Held, shown and never changed here. */
  kept: readonly KeptRole[];
  /** How many of `kept` are the person's own here (an inherited role is not). */
  keptDirect: number;
}

function whyKept(held: HeldRole, role: RoleDefinition | undefined): string {
  if (held.origin === "org") return "from the organisation";
  if (held.origin !== DIRECT) return "from a group";
  if (!role) return "not in the list of roles here";
  if (role.assign_via === "roster") return "given on the Developers page";
  if (role.assign_via === "owner") return "owner access is not changed here";
  return "above your own role";
}

export function roleEditor(
  member: Membership,
  actorBase: BaseRole,
  roles: readonly RoleDefinition[],
): RoleEditor {
  const options = editableRoles(actorBase, roles);
  const offered = new Set(options.map((r) => r.name));
  const held = heldRoles(member);
  const mine = (h: HeldRole) => h.origin === DIRECT && offered.has(h.role);
  const kept = held.filter((h) => !mine(h));
  return {
    options,
    start: new Set(held.filter(mine).map((h) => h.role)),
    kept: kept.map((h) => ({
      role: h.role,
      why: whyKept(
        h,
        roles.find((r) => r.name === h.role),
      ),
    })),
    keptDirect: kept.filter((h) => h.origin === DIRECT).length,
  };
}

/** ONE save: what was ticked, then what was cleared. A role not touched is never named. */
export function roleDeltas(
  editor: RoleEditor,
  chosen: ReadonlySet<string>,
): RoleDelta[] {
  const names = editor.options.map((r) => r.name);
  return [
    ...names
      .filter((n) => chosen.has(n) && !editor.start.has(n))
      .map((role): RoleDelta => ({ op: "assign", role })),
    ...names
      .filter((n) => editor.start.has(n) && !chosen.has(n))
      .map((role): RoleDelta => ({ op: "unassign", role })),
  ];
}
