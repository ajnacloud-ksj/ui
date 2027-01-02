import { useCallback, useEffect, useState } from "react";

import { Banner } from "@/components/banner";
import { Button } from "@/components/button";
import { Table } from "@/components/table";

import { listsActions, roleActions } from "./role-actions";
import { type CapabilityMenu, ROLE_DEFINE_CAPABILITY } from "./role-contract";
import { RoleEditor } from "./role-editor";
import { isBaseRoleName, type RoleDraft } from "./role-rules";
import { roleLabel } from "./role-sets";
import {
  isSlowAnswer,
  type ScopeMembersApi,
  ScopeMembersError,
  scopeMembersErrorCode,
  scopeMembersErrorMessage,
  SLOW_CHANGE_MESSAGE,
} from "./scope-api";
import type { BaseRole, Me, RoleDefinition, ScopeId } from "./scope-contract";
import { can, scopeParts } from "./scope-rules";

type Menu =
  | { state: "loading" }
  | { state: "failed" }
  /** `listed` false: the app has no capability menu yet (it was not deployed with one). */
  | { state: "ready"; listed: boolean; menu: CapabilityMenu };

const NO_MENU: CapabilityMenu = {
  app_ns: "",
  capabilities: [],
  starter_roles: [],
};

function readMenu(api: ScopeMembersApi, scope: ScopeId): Promise<Menu> {
  const { org, appNs } = scopeParts(scope);
  if (!org || !appNs) return Promise.resolve({ state: "failed" });
  return api.capabilityMenu(appNs, org).then(
    (menu): Menu => ({
      state: "ready",
      listed: true,
      menu,
    }),
    (error: unknown): Menu =>
      error instanceof ScopeMembersError && error.raw === "no_capability_menu"
        ? { state: "ready", listed: false, menu: NO_MENU }
        : { state: "failed" },
  );
}

function Mark({ on }: { on: boolean }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      className={`size-4 ${on ? "text-ajna-success" : "text-ajna-muted-foreground"}`}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={on ? "M3 8.5l3.5 3.5L13 4.5" : "M5 8h6"} />
    </svg>
  );
}

/** What the signed-in person may put into a role here, or null: they define none. */
interface Composer {
  me: Me;
  base: BaseRole;
}

/**
 * The app's own admin defines its roles, and so does an admin of its organisation, who holds
 * every action of the app there. The organisation's answer is read only when the app's own does
 * not settle it. The server decides every save.
 */
async function readComposer(
  api: ScopeMembersApi,
  orgScope: ScopeId | undefined,
  me: Me,
  viaOrg: boolean,
  roles: readonly RoleDefinition[],
): Promise<{ me: Me; throughOrg: boolean; base: BaseRole } | null> {
  const of = (who: Me, throughOrg: boolean) => {
    const base = roles.find((r) => r.name === who.role_name)?.base;
    return base && can(who, ROLE_DEFINE_CAPABILITY)
      ? { me: who, throughOrg, base }
      : null;
  };
  const own = of(me, viaOrg);
  if (own || viaOrg || !orgScope) return own;
  // Not a member of the organisation, or no answer: nothing is offered.
  const org = await api.me(orgScope).catch(() => null);
  return org && of(org, true);
}

/** A role of this organisation the person may change: never a built-in one, never one above
 *  their own. */
function mayChange(role: RoleDefinition, composer: Composer): boolean {
  if (role.read_only || isBaseRoleName(role.name)) return false;
  return (role.effective_capabilities ?? []).every((c) => can(composer.me, c));
}

type Notice =
  { kind: "done"; text: string } | { kind: "refused"; error: unknown };

interface RolesTabProps {
  api: ScopeMembersApi;
  scope: ScopeId;
  orgScope?: ScopeId;
  label: string;
  roles: readonly RoleDefinition[];
  me: Me;
  /** `me` is the person's answer in the organisation (they are not a member of the app). */
  viaOrg: boolean;
  /** A role was saved: the roles are read again. */
  onChanged: () => void;
  onSignInAgain?: () => void;
}

/**
 * The app's roles: what each may do, and, for a person who defines them, "New role" and "Change".
 * The menu is read when this shows (its tab opens).
 */
export function RolesTab({
  api,
  scope,
  orgScope,
  label,
  roles,
  me,
  viaOrg,
  onChanged,
  onSignInAgain,
}: RolesTabProps) {
  const [menu, setMenu] = useState<Menu>({ state: "loading" });
  const [found, setFound] =
    useState<Awaited<ReturnType<typeof readComposer>>>(null);
  const [editing, setEditing] = useState<RoleDefinition | "new" | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const load = useCallback(() => {
    let live = true;
    void readMenu(api, scope).then((next) => live && setMenu(next));
    return () => {
      live = false;
    };
  }, [api, scope]);
  useEffect(load, [load]);
  useEffect(() => {
    let live = true;
    void readComposer(api, orgScope, me, viaOrg, roles).then(
      (next) => live && setFound(next),
    );
    return () => {
      live = false;
    };
  }, [api, orgScope, me, viaOrg, roles]);

  if (!listsActions(roles)) return null;
  if (menu.state === "loading")
    return (
      <p className="text-sm" role="status">
        Loading the roles…
      </p>
    );
  if (menu.state === "failed")
    return (
      <div className="space-y-2">
        <p className="text-sm" role="alert">
          The roles could not load.
        </p>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            setMenu({ state: "loading" });
            load();
          }}
        >
          Try again
        </Button>
      </div>
    );

  // An admin of the organisation holds every action of the app there.
  const composer: Composer | null = found && {
    base: found.base,
    me: found.throughOrg
      ? {
          ...found.me,
          capabilities: [
            ...found.me.capabilities,
            ...menu.menu.capabilities.map((c) => c.name),
          ],
        }
      : found.me,
  };

  const save = async (before: RoleDefinition | null, draft: RoleDraft) => {
    setNotice(null);
    try {
      await api.putRole(scope, draft.name, {
        base: draft.base as BaseRole,
        capabilities: [...draft.capabilities],
        expected_version: before?.version ?? 0,
      });
      setEditing(null);
      setNotice({
        kind: "done",
        text: `The role ${roleLabel(roles, draft.name)} is saved. Give it to people with Edit roles or an invitation.`,
      });
      onChanged();
    } catch (error) {
      console.error(
        `Members: a role could not be saved (${scopeMembersErrorCode(error)})`,
      );
      setNotice({ kind: "refused", error });
      // Saved perhaps, or changed by someone else: start again from the list as it is now.
      if (
        isSlowAnswer(error) ||
        scopeMembersErrorCode(error) === "version_conflict"
      ) {
        setEditing(null);
        onChanged();
      }
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="m-0 max-w-prose text-sm text-ajna-muted-foreground">
          {`What each role allows in ${label}. A person with several roles can do everything their roles allow together.`}
        </p>
        {composer && menu.listed && editing === null && (
          <Button
            variant="outline"
            onClick={() => {
              setNotice(null);
              setEditing("new");
            }}
            data-testid="roles-new"
          >
            New role
          </Button>
        )}
      </div>
      <div aria-live="polite">
        {notice && (
          <Banner
            variant={notice.kind === "done" ? "success" : "destructive"}
            data-testid="roles-notice"
            title={
              notice.kind === "done"
                ? notice.text
                : isSlowAnswer(notice.error)
                  ? SLOW_CHANGE_MESSAGE
                  : scopeMembersErrorMessage(notice.error)
            }
            action={
              notice.kind === "refused" &&
              scopeMembersErrorCode(notice.error) === "reauth" &&
              onSignInAgain ? (
                <Banner.Action onClick={onSignInAgain}>
                  Sign in again
                </Banner.Action>
              ) : undefined
            }
          />
        )}
      </div>
      {editing !== null && composer && (
        <RoleEditor
          key={editing === "new" ? "" : editing.name}
          menu={menu.menu}
          me={composer.me}
          actorBase={composer.base}
          role={editing === "new" ? null : editing}
          existingNames={roles.map((r) => r.name)}
          onSave={(draft) => save(editing === "new" ? null : editing, draft)}
          onCancel={() => setEditing(null)}
        />
      )}
      {!menu.listed && (
        <p className="m-0 text-sm">
          {`${label} has not listed its own actions yet, so only the general ones show.`}
        </p>
      )}
      <div
        role="region"
        aria-label={`What each role allows in ${label}`}
        // A keyboard user scrolls the columns that do not fit.
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
        tabIndex={0}
        className="overflow-x-auto"
      >
        <Table aria-label={`Roles of ${label}`}>
          <Table.Header>
            <Table.Row>
              <Table.Head scope="col">Action</Table.Head>
              {roles.map((r) => (
                <Table.Head key={r.name} scope="col">
                  {roleLabel(roles, r.name)}
                  {composer && editing === null && mayChange(r, composer) && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="ml-1"
                      aria-label={`Change the role ${roleLabel(roles, r.name)}`}
                      onClick={() => {
                        setNotice(null);
                        setEditing(r);
                      }}
                      data-testid={`roles-change-${r.name}`}
                    >
                      Change
                    </Button>
                  )}
                </Table.Head>
              ))}
            </Table.Row>
          </Table.Header>
          <Table.Body>
            {roleActions(roles, menu.menu.capabilities).map((action) => (
              <Table.Row
                key={action.name}
                data-testid={`role-action-${action.name}`}
              >
                <Table.Head scope="row" className="whitespace-normal">
                  {action.label}
                </Table.Head>
                {roles.map((r) => (
                  <Table.Cell key={r.name}>
                    <Mark on={action.roles.has(r.name)} />
                    <span className="sr-only">
                      {action.roles.has(r.name) ? "Yes" : "No"}
                    </span>
                  </Table.Cell>
                ))}
              </Table.Row>
            ))}
          </Table.Body>
        </Table>
      </div>
    </div>
  );
}
