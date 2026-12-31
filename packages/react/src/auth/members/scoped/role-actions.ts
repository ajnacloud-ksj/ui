/**
 * What each role of an app may do, in words: the roles list (each role with its effective
 * capabilities) and the app's capability menu (each capability's label, from the app's code).
 */
import type { MenuCapability } from "./role-contract";
import type { RoleDefinition } from "./scope-contract";

/**
 * The platform's own capabilities that do something in an app, in words. `members.*` reads as
 * one. `roles.define` is left out: it counts on the organisation's record only.
 */
const PLATFORM_ACTIONS: readonly (readonly [string, string])[] = [
  ["scope.read", "Open the app and see its data"],
  ["data.write", "Change general data"],
  ["members.invite", "Manage members"],
  ["owners.manage", "Add and change owners"],
  ["settings.write", "Change the app's settings"],
  ["data.import", "Import data"],
  ["data.export", "Export data"],
  ["audit.read", "See the activity"],
];
const PLATFORM_NAME = /^(scope|data|members|owners|settings|audit|roles)\./;

export interface RoleAction {
  name: string;
  label: string;
  /** The names of the roles that allow it. */
  roles: ReadonlySet<string>;
}

/** True when the server says what each role may do (an older cell does not). */
export function listsActions(roles: readonly RoleDefinition[]): boolean {
  return roles.length > 0 && roles.every((r) => r.effective_capabilities);
}

/** The app's actions first (what tells its roles apart), then the platform's. One that no role
 *  allows is left out only when it is the platform's. */
export function roleActions(
  roles: readonly RoleDefinition[],
  menu: readonly Pick<MenuCapability, "name" | "label">[],
): RoleAction[] {
  const allowing = (name: string) =>
    new Set(
      roles
        .filter((r) => r.effective_capabilities?.includes(name))
        .map((r) => r.name),
    );
  return [
    ...menu
      .filter((c) => !PLATFORM_NAME.test(c.name))
      .map((c) => ({ name: c.name, label: c.label, roles: allowing(c.name) })),
    ...PLATFORM_ACTIONS.map(([name, label]) => ({
      name,
      label,
      roles: allowing(name),
    })).filter((a) => a.roles.size > 0),
  ];
}
