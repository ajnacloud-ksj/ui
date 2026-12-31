import { Badge } from "@/components/badge";
import { Button } from "@/components/button";
import { DropdownMenu } from "@/components/dropdown-menu";

import type { ConfirmRequest } from "./confirm-dialog";
import { ago, initials, inviteEnds, seconds } from "./member-time";
import { hasOwnEntry, heldRoles, roleLabel, severalRoles } from "./role-sets";
import type { ScopeMembersApi } from "./scope-api";
import type {
  BaseRole,
  Me,
  Membership,
  RoleDefinition,
  ScopeId,
} from "./scope-contract";
import { assignableRoles, can, roleRank } from "./scope-rules";

const STATUS = {
  invited: { label: "Invited", variant: "info" },
  active: { label: "Active", variant: "success" },
  suspended: { label: "Suspended", variant: "warning" },
} as const;

/** The columns of a member row from 640 px: person, role, status, added, actions. On a phone
 *  the row is a card: the cells stack and each says what it is. */
export const MEMBER_COLUMNS =
  "sm:grid sm:grid-cols-[minmax(0,2.2fr)_minmax(0,1fr)_minmax(0,1.3fr)_minmax(0,1.3fr)_2.5rem] sm:items-center sm:gap-4";

function word(text: string): string {
  return text ? text[0].toUpperCase() + text.slice(1) : text;
}

interface ScopeMemberRowProps {
  api: ScopeMembersApi;
  scope: ScopeId;
  /** The scope's name for people: "Remove from <label>". */
  label: string;
  member: Membership;
  me: Me;
  actorBase: BaseRole | undefined;
  roles: readonly RoleDefinition[];
  /** The role column's heading, said to a screen reader on each row. */
  roleColumn: string;
  /** A person's name or email, from the members this screen holds (no extra read). */
  nameOf: (sub: string) => string | undefined;
  /** No action at all: the member's role or status is unknown, or the actor's role is. */
  readOnly: boolean;
  /** False once the step-up window is over: every action is disabled. */
  fresh: boolean;
  now: number;
  ask: (request: ConfirmRequest) => void;
  /** Opens "Edit roles" (a cell with several roles per person). */
  onEditRoles: (member: Membership) => void;
}

/** One member: each action shows only with its capability, in one menu, and is confirmed. */
export function ScopeMemberRow({
  api,
  scope,
  label,
  member: m,
  me,
  actorBase,
  roles,
  roleColumn,
  nameOf,
  readOnly,
  fresh,
  now,
  ask,
  onEditRoles,
}: ScopeMemberRowProps) {
  const several = severalRoles(roles);
  const held = heldRoles(m);
  // The page's own rule (the server decides again): nobody above you, by any role they hold.
  const notAbove =
    actorBase !== undefined &&
    held.every((h) => {
      const base = roles.find((r) => r.name === h.role)?.base;
      return base === undefined || roleRank(base) <= roleRank(actorBase);
    });
  const canEditRoles =
    several &&
    !readOnly &&
    can(me, "members.role.assign") &&
    notAbove &&
    hasOwnEntry(m);
  const offered = actorBase ? assignableRoles(actorBase, roles) : [];
  const canChangeRole =
    !several &&
    !readOnly &&
    can(me, "members.role.assign") &&
    offered.some((r) => r.name === m.role_name);
  const canSuspend =
    !readOnly && can(me, "members.suspend") && m.status !== "invited";
  const canRemove = !readOnly && can(me, "members.remove");
  const status = STATUS[m.status as keyof typeof STATUS];
  const ends =
    m.status === "invited" ? inviteEnds(m.invite_expires_at, now) : null;
  const shown = m.name || m.email;
  const by = nameOf(m.granted_by);
  const grantedAt = seconds(m.granted_at);
  const anyAction = canEditRoles || canChangeRole || canSuspend || canRemove;
  const isYou = me.sub !== undefined && me.sub === m.sub;

  const changeRole = (next: string) =>
    ask({
      title: "Change the role",
      description: `${m.email} becomes ${word(next)}.`,
      confirmText: "Change the role",
      run: async () => {
        await api.changeRole(scope, m.sub, next);
      },
    });

  return (
    <li
      data-testid={`scope-member-${m.sub}`}
      className={`relative flex flex-wrap items-center gap-2 border-t border-ajna-border px-4 py-3 first:border-t-0 ${MEMBER_COLUMNS}`}
    >
      <div className="flex min-w-0 basis-full items-center gap-3 pr-12 sm:basis-auto sm:pr-0">
        <span
          aria-hidden="true"
          className="flex size-9 flex-none items-center justify-center rounded-full bg-ajna-info-tint text-[13px] font-bold text-ajna-info"
        >
          {initials(shown)}
        </span>
        <span className="flex min-w-0 flex-col">
          {m.name && (
            <span className="truncate font-semibold">
              {m.name}
              {isYou && (
                <span className="font-normal text-ajna-muted-foreground">
                  {" "}
                  (you)
                </span>
              )}
            </span>
          )}
          <span
            className={
              m.name
                ? "truncate text-sm text-ajna-muted-foreground"
                : "truncate font-semibold"
            }
          >
            {m.email}
            {!m.name && isYou && (
              <span className="font-normal text-ajna-muted-foreground">
                {" "}
                (you)
              </span>
            )}
          </span>
        </span>
      </div>
      {/* On a phone the role is a chip beside the status (the MembersPhoneV2 board). */}
      <div className="rounded-ajna-sm border border-ajna-border bg-ajna-muted px-2 py-0.5 text-xs sm:rounded-none sm:border-0 sm:bg-transparent sm:p-0 sm:text-sm">
        <span className="sr-only">{`${roleColumn}: `}</span>
        {several
          ? held
              .map(
                (h) =>
                  roleLabel(roles, h.role) +
                  (h.origin === "direct" ? "" : " (inherited)"),
              )
              .join(", ")
          : word(m.role_name)}
      </div>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 sm:flex-col sm:items-start">
        <span className="sr-only">Status: </span>
        {status ? (
          <Badge
            variant={status.variant}
            className="h-auto px-2.5 py-[3px] font-bold"
          >
            {status.label}
          </Badge>
        ) : (
          <span className="text-sm">{String(m.status)}</span>
        )}
        {ends && (
          <span className="text-xs text-ajna-muted-foreground">{ends}</span>
        )}
      </div>
      <div className="flex basis-full flex-col text-sm sm:basis-auto">
        <span className="sr-only">Added: </span>
        {Number.isFinite(grantedAt) && <span>{ago(grantedAt, now)}</span>}
        <span className="text-xs text-ajna-muted-foreground">
          {m.added === "org_owner"
            ? "Added automatically (organisation owner)"
            : by
              ? `by ${by}`
              : null}
        </span>
      </div>
      <div className="absolute right-4 top-3 sm:static sm:justify-self-end">
        {anyAction && (
          <DropdownMenu.Root>
            <DropdownMenu.Trigger
              render={
                <Button
                  variant="outline"
                  shape="square"
                  aria-label={`Actions for ${m.email}`}
                  disabled={!fresh}
                  data-testid={`scope-member-${m.sub}-actions`}
                />
              }
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 16 16"
                className="size-4"
                fill="currentColor"
              >
                <circle cx="8" cy="3" r="1.5" />
                <circle cx="8" cy="8" r="1.5" />
                <circle cx="8" cy="13" r="1.5" />
              </svg>
            </DropdownMenu.Trigger>
            <DropdownMenu.Content align="end">
              {canChangeRole && (
                <DropdownMenu.Group>
                  <DropdownMenu.Label>Role</DropdownMenu.Label>
                  <DropdownMenu.RadioGroup
                    value={m.role_name}
                    onValueChange={(next: string) => {
                      if (next !== m.role_name) changeRole(next);
                    }}
                  >
                    {offered.map((r) => (
                      <DropdownMenu.RadioItem
                        key={r.name}
                        value={r.name}
                        disabled={!fresh}
                        data-testid={`scope-member-${m.sub}-role-${r.name}`}
                      >
                        {word(r.name)}
                      </DropdownMenu.RadioItem>
                    ))}
                  </DropdownMenu.RadioGroup>
                </DropdownMenu.Group>
              )}
              {canEditRoles && (
                <DropdownMenu.Item
                  disabled={!fresh}
                  data-testid={`scope-member-${m.sub}-edit-roles`}
                  onClick={() => onEditRoles(m)}
                >
                  Edit roles
                </DropdownMenu.Item>
              )}
              {(canChangeRole || canEditRoles) && (canSuspend || canRemove) && (
                <DropdownMenu.Separator />
              )}
              {canSuspend && m.status === "suspended" && (
                <DropdownMenu.Item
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
                  Resume access
                </DropdownMenu.Item>
              )}
              {canSuspend && m.status === "active" && (
                <DropdownMenu.Item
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
                  Suspend access
                </DropdownMenu.Item>
              )}
              {canRemove && (
                <DropdownMenu.Item
                  variant="destructive"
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
                  {`Remove from ${label}`}
                </DropdownMenu.Item>
              )}
            </DropdownMenu.Content>
          </DropdownMenu.Root>
        )}
      </div>
    </li>
  );
}
