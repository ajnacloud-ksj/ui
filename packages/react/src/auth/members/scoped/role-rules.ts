/**
 * The pure rules of the role builder. The server refuses the same things; the screen shows each
 * refusal before sending, by name, and never changes a draft to make it pass.
 */
import { type CapabilityMenu, ROLE_NAME_PATTERN } from "./role-contract";
import {
  BASE_ROLES,
  type BaseRole,
  type Capability,
  type Me,
  type RoleDefinition,
} from "./scope-contract";
import { can, roleRank } from "./scope-rules";

export interface RoleDraft {
  name: string;
  base: string;
  capabilities: readonly Capability[];
}

export interface DraftContext {
  menu: CapabilityMenu;
  me: Me;
  actorBase: BaseRole;
  existingNames: readonly string[];
  /** True for a new role (its name is checked); false when editing one. */
  isNew: boolean;
}

export type DraftProblemCode =
  | "invalid_name"
  | "base_role_read_only"
  | "name_in_use"
  | "unknown_role"
  | "above_own_role"
  | "unknown_capability"
  | "not_held"
  | "above_base";

export interface DraftProblem {
  code: DraftProblemCode;
  message: string;
}

export function isBaseRoleName(name: string): boolean {
  return (BASE_ROLES as readonly string[]).includes(name);
}

function nameProblems(draft: RoleDraft, ctx: DraftContext): DraftProblem[] {
  if (!ctx.isNew) return [];
  if (isBaseRoleName(draft.name))
    return [
      {
        code: "base_role_read_only",
        message: `"${draft.name}" is a base role. Choose another name.`,
      },
    ];
  if (!ROLE_NAME_PATTERN.test(draft.name))
    return [
      {
        code: "invalid_name",
        message:
          "A name has lower-case letters, digits, - or _, and starts with a letter.",
      },
    ];
  // Built in on every dev cell, and reserved everywhere: it is not listed elsewhere.
  if (draft.name === "developer")
    return [
      {
        code: "name_in_use",
        message: '"developer" is a built-in role. Choose another name.',
      },
    ];
  if (ctx.existingNames.includes(draft.name))
    return [
      { code: "name_in_use", message: `A role "${draft.name}" exists here.` },
    ];
  return [];
}

function baseProblems(draft: RoleDraft, ctx: DraftContext): DraftProblem[] {
  if (!isBaseRoleName(draft.base))
    return [
      {
        code: "unknown_role",
        message: `"${draft.base}" is not a base role.`,
      },
    ];
  if (roleRank(draft.base as BaseRole) > roleRank(ctx.actorBase))
    return [
      {
        code: "above_own_role",
        message: "You cannot choose a base role above your own.",
      },
    ];
  return [];
}

/** An action that writes tables needs a base that may change data: every base but viewer. */
export function needsMember(
  base: string,
  capability: { tables: readonly unknown[] },
): boolean {
  return base === "viewer" && capability.tables.length > 0;
}

function capabilityProblems(
  draft: RoleDraft,
  ctx: DraftContext,
): DraftProblem[] {
  const menu = new Map(ctx.menu.capabilities.map((c) => [c.name, c]));
  return draft.capabilities.flatMap((cap): DraftProblem[] => {
    const listed = menu.get(cap);
    if (!listed)
      return [
        {
          code: "unknown_capability",
          message: `"${cap}" is not in this app's capability menu.`,
        },
      ];
    if (!can(ctx.me, cap))
      return [
        {
          code: "not_held",
          message: `You cannot give "${listed.label}": you do not have it yourself.`,
        },
      ];
    if (needsMember(draft.base, listed))
      return [
        {
          code: "above_base",
          message: `"${listed.label}" changes data, so the role must start as Member.`,
        },
      ];
    return [];
  });
}

/** Every reason the server would refuse this draft, by name. Empty means it can be sent. */
export function draftProblems(
  draft: RoleDraft,
  ctx: DraftContext,
): DraftProblem[] {
  return [
    ...nameProblems(draft, ctx),
    ...baseProblems(draft, ctx),
    ...capabilityProblems(draft, ctx),
  ];
}

/** The capabilities of a stored role that the app's menu no longer contains. */
export function unknownCapabilities(
  role: RoleDefinition,
  menu: CapabilityMenu,
): Capability[] {
  const known = new Set(menu.capabilities.map((c) => c.name));
  return role.capabilities.filter((c) => !known.has(c));
}

export interface RoleChanges {
  base: [string | null, string];
  added: Capability[];
  removed: Capability[];
}

/** What a save changes, for the confirmation and the version list. */
export function roleChanges(
  before: { base: string; capabilities: readonly Capability[] } | null,
  after: { base: string; capabilities: readonly Capability[] },
): RoleChanges {
  const was = new Set(before?.capabilities ?? []);
  const now = new Set(after.capabilities);
  return {
    base: [before?.base ?? null, after.base],
    added: after.capabilities.filter((c) => !was.has(c)),
    removed: (before?.capabilities ?? []).filter((c) => !now.has(c)),
  };
}
