import { Badge } from "@/components/badge";
import { Button } from "@/components/button";
import { Table } from "@/components/table";

import type { ConfirmRequest } from "./confirm-dialog";
import type { ScopeMembersApi } from "./scope-api";
import type {
  BaseRole,
  Me,
  Membership,
  RoleDefinition,
  ScopeId,
} from "./scope-contract";
import { nativeSelect } from "./scope-invite-dialog";
import { assignableRoles, can } from "./scope-rules";

const STATUS = {
  invited: { label: "Invited", variant: "info" },
  active: { label: "Active", variant: "success" },
  suspended: { label: "Suspended", variant: "warning" },
} as const;

interface ScopeMemberRowProps {
  api: ScopeMembersApi;
  scope: ScopeId;
  member: Membership;
  me: Me;
  actorBase: BaseRole | undefined;
  roles: readonly RoleDefinition[];
  /** No action at all: the member's role or status is unknown, or the actor's role is. */
  readOnly: boolean;
  /** False once the step-up window is over: every action is disabled. */
  fresh: boolean;
  ask: (request: ConfirmRequest) => void;
}

/** One member: each action shows only with its capability and is confirmed first. */
export function ScopeMemberRow({
  api,
  scope,
  member: m,
  me,
  actorBase,
  roles,
  readOnly,
  fresh,
  ask,
}: ScopeMemberRowProps) {
  const offered = actorBase ? assignableRoles(actorBase, roles) : [];
  const canChangeRole =
    !readOnly &&
    can(me, "members.role.assign") &&
    offered.some((r) => r.name === m.role_name);
  const canSuspend =
    !readOnly && can(me, "members.suspend") && m.status !== "invited";
  const canRemove = !readOnly && can(me, "members.remove");
  const status = STATUS[m.status as keyof typeof STATUS];

  return (
    <Table.Row data-testid={`scope-member-${m.sub}`}>
      <Table.Cell>{m.email}</Table.Cell>
      <Table.Cell>
        {canChangeRole ? (
          <select
            aria-label={`Role for ${m.email}`}
            className={nativeSelect}
            value={m.role_name}
            disabled={!fresh}
            data-testid={`scope-member-${m.sub}-role`}
            onChange={(e) => {
              const next = e.target.value;
              ask({
                title: "Change the role",
                description: `${m.email} becomes ${next}.`,
                confirmText: "Change the role",
                run: async () => {
                  await api.changeRole(scope, m.sub, next);
                },
              });
            }}
          >
            {offered.map((r) => (
              <option key={r.name} value={r.name}>
                {r.name}
              </option>
            ))}
          </select>
        ) : (
          m.role_name
        )}
      </Table.Cell>
      <Table.Cell>
        {status ? (
          <Badge variant={status.variant}>{status.label}</Badge>
        ) : (
          String(m.status)
        )}
      </Table.Cell>
      <Table.Cell>
        <div className="flex flex-wrap gap-2">
          {canSuspend && m.status === "suspended" && (
            <Button
              size="sm"
              variant="secondary"
              disabled={!fresh}
              data-testid={`scope-member-${m.sub}-resume`}
              onClick={() =>
                ask({
                  title: "Resume access",
                  description: `${m.email} can sign in again.`,
                  confirmText: "Resume",
                  run: async () => {
                    await api.setStatus(scope, m.sub, "active");
                  },
                })
              }
            >
              Resume
            </Button>
          )}
          {canSuspend && m.status === "active" && (
            <Button
              size="sm"
              variant="secondary"
              disabled={!fresh}
              data-testid={`scope-member-${m.sub}-suspend`}
              onClick={() =>
                ask({
                  title: "Suspend access",
                  description: `${m.email} cannot sign in until resumed.`,
                  confirmText: "Suspend",
                  run: async () => {
                    await api.setStatus(scope, m.sub, "suspended");
                  },
                })
              }
            >
              Suspend
            </Button>
          )}
          {canRemove && (
            <Button
              size="sm"
              variant="secondary-destructive"
              disabled={!fresh}
              data-testid={`scope-member-${m.sub}-remove`}
              onClick={() =>
                ask({
                  title: "Remove the member",
                  description: `${m.email} loses all access here.`,
                  confirmText: "Remove",
                  destructive: true,
                  run: async () => {
                    await api.remove(scope, m.sub);
                  },
                })
              }
            >
              Remove
            </Button>
          )}
        </div>
      </Table.Cell>
    </Table.Row>
  );
}
