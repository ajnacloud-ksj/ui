import { useCallback, useEffect, useState } from "react";

import { Button } from "@/components/button";
import { Table } from "@/components/table";

import { listsActions, roleActions } from "./role-actions";
import type { MenuCapability } from "./role-contract";
import { roleLabel } from "./role-sets";
import { type ScopeMembersApi, ScopeMembersError } from "./scope-api";
import type { RoleDefinition, ScopeId } from "./scope-contract";
import { scopeParts } from "./scope-rules";

type Menu =
  | { state: "loading" }
  | { state: "failed" }
  /** `listed` false: the app has no capability menu yet (it was not deployed with one). */
  | { state: "ready"; listed: boolean; items: readonly MenuCapability[] };

function readMenu(api: ScopeMembersApi, scope: ScopeId): Promise<Menu> {
  const { org, appNs } = scopeParts(scope);
  if (!org || !appNs) return Promise.resolve({ state: "failed" });
  return api.capabilityMenu(appNs, org).then(
    (menu): Menu => ({
      state: "ready",
      listed: true,
      items: menu.capabilities,
    }),
    (error: unknown): Menu =>
      error instanceof ScopeMembersError && error.raw === "no_capability_menu"
        ? { state: "ready", listed: false, items: [] }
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

/** The app's roles and what each may do. The menu is read when this shows (its tab opens). */
export function RoleActionsTable({
  api,
  scope,
  label,
  roles,
}: {
  api: ScopeMembersApi;
  scope: ScopeId;
  label: string;
  roles: readonly RoleDefinition[];
}) {
  const [menu, setMenu] = useState<Menu>({ state: "loading" });
  const load = useCallback(() => {
    let live = true;
    void readMenu(api, scope).then((next) => live && setMenu(next));
    return () => {
      live = false;
    };
  }, [api, scope]);
  useEffect(load, [load]);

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
  return (
    <div className="space-y-3">
      <p className="m-0 text-sm text-ajna-muted-foreground">
        {`What each role allows in ${label}. A person with several roles can do everything their roles allow together.`}
      </p>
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
                </Table.Head>
              ))}
            </Table.Row>
          </Table.Header>
          <Table.Body>
            {roleActions(roles, menu.items).map((action) => (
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
