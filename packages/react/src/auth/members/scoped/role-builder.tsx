import { useCallback, useEffect, useState } from "react";

import { Badge } from "@/components/badge";
import { Banner } from "@/components/banner";
import { Button } from "@/components/button";
import { Table } from "@/components/table";

import { ConfirmDialog, type ConfirmRequest } from "./confirm-dialog";
import { type CapabilityMenu, ROLE_DEFINE_CAPABILITY } from "./role-contract";
import { RoleEditor } from "./role-editor";
import {
  isBaseRoleName,
  roleChanges,
  type RoleDraft,
  unknownCapabilities,
} from "./role-rules";
import { RoleVersions } from "./role-versions";
import {
  type ScopeMembersApi,
  ScopeMembersError,
  scopeMembersErrorMessage,
} from "./scope-api";
import type { BaseRole, Me, RoleDefinition, ScopeId } from "./scope-contract";
import { can, scopeParts, stepUpFresh } from "./scope-rules";
import { systemClock, useClock } from "./use-clock";

export interface RoleBuilderProps {
  api: ScopeMembersApi;
  /** An APP scope id exactly as `GET /v1/scopes` gave it: roles are defined per app. */
  scope: ScopeId;
  label: string;
  nowSeconds?: () => number;
  /** The host's way to sign in again and come back to this page. When given, the
   *  step-up banner ("Sign in again to …") shows a "Sign in again" button that calls it.
   *  Without it, the banner has no button. */
  onSignInAgain?: () => void;
}

interface Loaded {
  /** null: the person holds no record in the scope (an operator on an org): read-only. */
  me: Me | null;
  roles: RoleDefinition[];
  menu: CapabilityMenu;
}

type Load =
  | { scope: ScopeId; state: "failed"; error: unknown }
  | { scope: ScopeId; state: "ready"; data: Loaded };

/** The app namespace of a received app scope id, or an error message. */
function appNsOf(
  scope: ScopeId,
): { appNs: string; org: string } | { problem: string } {
  try {
    const parts = scopeParts(scope);
    if (parts.kind !== "app" || !parts.appNs || !parts.org)
      return { problem: "Roles are defined for one app in an org." };
    return { appNs: parts.appNs, org: parts.org };
  } catch (error) {
    return { problem: error instanceof Error ? error.message : String(error) };
  }
}

/** The capability menu failed: the screen names that read, not the scope. */
class MenuReadError extends Error {
  constructor(readonly cause: unknown) {
    super("The app's list of capabilities could not load.");
  }
}

async function loadRoles(
  api: ScopeMembersApi,
  scope: ScopeId,
  app: { appNs: string; org: string },
) {
  const me = await api.me(scope).catch((error: unknown) => {
    // No record here (404 not_member): roles and the menu are still readable (an operator
    // reads them, §14d.8); the server answers each read for itself.
    if (error instanceof ScopeMembersError && error.code === "not_member")
      return null;
    throw error;
  });
  if (me && !can(me, "members.read") && !can(me, ROLE_DEFINE_CAPABILITY))
    throw new ScopeMembersError("forbidden", 403);
  const [roles, menu] = await Promise.all([
    api.roles(scope),
    api.capabilityMenu(app.appNs, app.org).catch((error: unknown) => {
      throw new MenuReadError(error);
    }),
  ]);
  return { me, roles, menu };
}

/** A role name as people read it, as on the Members page ("picker" → "Picker"). The roles
 *  answer has no display label of its own. */
function word(text: string): string {
  return text ? text[0].toUpperCase() + text.slice(1) : text;
}

function describeChange(
  role: string,
  before: RoleDefinition | null,
  draft: RoleDraft,
) {
  const c = roleChanges(before, draft);
  const parts = [
    c.base[0] === c.base[1]
      ? `base ${c.base[1]}`
      : `base ${c.base[0] ?? "none"} → ${c.base[1]}`,
    c.added.length ? `adds ${c.added.join(", ")}` : "",
    c.removed.length ? `removes ${c.removed.join(", ")}` : "",
  ].filter(Boolean);
  return `${role}: ${parts.join("; ")}.`;
}

/**
 * The org admin's role builder for ONE app in that org (§7a): the base roles (read-only) and the
 * org's own roles, each versioned. can() decides what is shown; every save is confirmed.
 */
export function RoleBuilder({
  api,
  scope,
  label,
  nowSeconds = systemClock,
  onSignInAgain,
}: RoleBuilderProps) {
  const target = appNsOf(scope);
  const app = "appNs" in target ? target : null;
  const appNs = app?.appNs ?? null;
  const appOrg = app?.org ?? null;
  const [load, setLoad] = useState<Load | null>(null);
  const [editing, setEditing] = useState<RoleDefinition | "new" | null>(null);
  const [history, setHistory] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<ConfirmRequest | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const now = useClock(nowSeconds);

  const reload = useCallback(() => {
    if (!appNs || !appOrg) return;
    loadRoles(api, scope, { appNs, org: appOrg }).then(
      (data) => {
        setLoad({ scope, state: "ready", data });
        // A role being changed follows the fresh list, so its next save sends the CURRENT
        // version (after a version_conflict too); a role that is gone closes the editor.
        setEditing((open) =>
          open === null || open === "new"
            ? open
            : (data.roles.find((r) => r.name === open.name) ?? null),
        );
      },
      (error: unknown) => setLoad({ scope, state: "failed", error }),
    );
  }, [api, scope, appNs, appOrg]);
  useEffect(reload, [reload]);

  const title = `Roles: ${label}`;
  if ("problem" in target)
    return (
      <Banner
        variant="destructive"
        data-testid="role-builder-error"
        title="This page cannot open"
        description={target.problem}
      />
    );
  if (!load || load.scope !== scope) return <p>Loading roles…</p>;
  if (load.state === "failed")
    return (
      <Banner
        variant="destructive"
        data-testid="role-builder-error"
        title={title}
        description={
          load.error instanceof MenuReadError
            ? `${load.error.message} Reload the page. If it still does not load, tell your platform admin.`
            : scopeMembersErrorMessage(load.error)
        }
      />
    );

  const { me, roles, menu } = load.data;
  const canDefine = me !== null && can(me, ROLE_DEFINE_CAPABILITY);
  const fresh = me !== null && stepUpFresh(me, now);
  const actorBase: BaseRole | undefined = me
    ? roles.find((r) => r.name === me.role_name)?.base
    : undefined;
  const stale = roles
    .map((r) => ({ name: r.name, caps: unknownCapabilities(r, menu) }))
    .filter((r) => r.caps.length > 0);

  const save = (before: RoleDefinition | null, draft: RoleDraft) =>
    setConfirming({
      title: before ? "Save a new version" : "Create the role",
      description: describeChange(draft.name, before, draft),
      confirmText: before ? "Save" : "Create",
      run: async () => {
        try {
          await api.putRole(scope, draft.name, {
            base: draft.base as BaseRole,
            capabilities: [...draft.capabilities],
            expected_version: before?.version ?? 0,
          });
          setNotice(null);
          setEditing(null);
        } catch (error) {
          setNotice(scopeMembersErrorMessage(error));
        }
        reload();
      },
    });

  return (
    <section className="space-y-4" aria-label="Roles">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">{title}</h2>
        {canDefine && (
          <Button
            disabled={!fresh || !actorBase || editing !== null}
            onClick={() => setEditing("new")}
            data-testid="role-builder-new"
          >
            New role
          </Button>
        )}
      </header>
      {canDefine && !actorBase && (
        <Banner
          variant="destructive"
          data-testid="role-builder-actor-role-unknown"
          title={`Your own role (${me?.role_name}) is not defined here: no change is offered.`}
        />
      )}
      {me === null && (
        <Banner
          variant="neutral"
          data-testid="role-builder-read-only"
          title={`You are not a member of ${label}: the roles are shown read-only.`}
        />
      )}
      {canDefine && !fresh && (
        <Banner
          variant="warning"
          data-testid="role-builder-reauth"
          title="Sign in again to change roles: admin changes need a sign-in from the last hour."
          action={
            onSignInAgain ? (
              <Banner.Action onClick={onSignInAgain}>
                Sign in again
              </Banner.Action>
            ) : undefined
          }
        />
      )}
      {stale.length > 0 && (
        <Banner
          variant="destructive"
          data-testid="role-builder-unknown-capabilities"
          title="Some roles name capabilities this app no longer has"
          description={stale
            .map((r) => `${r.name}: ${r.caps.join(", ")}`)
            .join(" · ")}
        />
      )}
      {notice && (
        <Banner
          variant="destructive"
          data-testid="role-builder-notice"
          title={notice}
        />
      )}
      <Table>
        <Table.Header>
          <Table.Row>
            <Table.Head>Role</Table.Head>
            <Table.Head>Base</Table.Head>
            <Table.Head>Added capabilities</Table.Head>
            <Table.Head>Version</Table.Head>
            <Table.Head>Actions</Table.Head>
          </Table.Row>
        </Table.Header>
        <Table.Body>
          {roles.map((r) => {
            const base = isBaseRoleName(r.name);
            return (
              <Table.Row key={r.name} data-testid={`role-${r.name}`}>
                <Table.Cell>
                  {word(r.name)}{" "}
                  {base && <Badge variant="outline">Base role</Badge>}
                </Table.Cell>
                <Table.Cell>{word(r.base)}</Table.Cell>
                <Table.Cell>
                  {base
                    ? ""
                    : r.capabilities
                        .map((c) => {
                          const known = menu.capabilities.find(
                            (m) => m.name === c,
                          );
                          return known
                            ? known.label
                            : `${c} (unknown: not in this app's menu)`;
                        })
                        .join(", ")}
                </Table.Cell>
                <Table.Cell>{base ? "" : r.version}</Table.Cell>
                <Table.Cell>
                  <div className="flex flex-wrap gap-2">
                    {canDefine && !base && actorBase && (
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={!fresh || editing !== null}
                        onClick={() => setEditing(r)}
                        data-testid={`role-${r.name}-edit`}
                      >
                        Change
                      </Button>
                    )}
                    {!base && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          setHistory(history === r.name ? null : r.name)
                        }
                        data-testid={`role-${r.name}-versions`}
                      >
                        Versions
                      </Button>
                    )}
                  </div>
                </Table.Cell>
              </Table.Row>
            );
          })}
        </Table.Body>
      </Table>
      {history && <RoleVersions api={api} scope={scope} name={history} />}
      {editing !== null && actorBase && me && (
        <RoleEditor
          menu={menu}
          me={me}
          actorBase={actorBase}
          role={editing === "new" ? null : editing}
          existingNames={roles.map((r) => r.name)}
          fresh={fresh}
          onSave={(draft) => save(editing === "new" ? null : editing, draft)}
          onCancel={() => setEditing(null)}
        />
      )}
      <ConfirmDialog request={confirming} onClose={() => setConfirming(null)} />
    </section>
  );
}
