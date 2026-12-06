import { useCallback, useEffect, useState } from "react";

import { Badge } from "@/components/badge";
import { Banner } from "@/components/banner";
import { Button } from "@/components/button";
import { Table } from "@/components/table";

import {
  ConfirmDialog,
  type ConfirmRequest,
} from "../members/scoped/confirm-dialog";
import { type AccountApi, accountErrorMessage } from "./account-api";
import type { AccountMembership, AccountSession } from "./account-contract";

type ListLoad<T> =
  | { state: "loading" }
  | { state: "failed"; error: unknown }
  | { state: "ready"; items: T[] };

/** Loads one list on its own, so a list that fails never blocks the rest of the screen. */
function useList<T>(load: () => Promise<T[]>) {
  const [list, setList] = useState<ListLoad<T>>({ state: "loading" });
  const reload = useCallback(() => {
    load().then(
      (items) => setList({ state: "ready", items }),
      (error: unknown) => setList({ state: "failed", error }),
    );
  }, [load]);
  useEffect(reload, [reload]);
  return [list, reload] as const;
}

/**
 * Sign out everywhere (always offered), and the recorded sign-ins: end one. Each end is
 * confirmed and recorded by the server.
 */
export function SessionsSection({ api }: { api: AccountApi }) {
  const load = useCallback(() => api.sessions(), [api]);
  const [list, reload] = useList(load);
  const [confirming, setConfirming] = useState<ConfirmRequest | null>(null);
  const [error, setError] = useState<string | null>(null);
  const ask = (request: ConfirmRequest) =>
    setConfirming({
      ...request,
      run: async () => {
        try {
          await request.run();
          setError(null);
        } catch (failure) {
          setError(accountErrorMessage(failure));
        }
        reload();
      },
    });
  return (
    <section aria-label="Sessions" className="space-y-3">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-base font-semibold">Where you are signed in</h3>
        <Button
          variant="secondary-destructive"
          data-testid="account-sign-out-everywhere"
          onClick={() =>
            ask({
              title: "Sign out everywhere",
              description:
                "Every session ends, this one too. You sign in again here.",
              confirmText: "Sign out everywhere",
              destructive: true,
              run: () => api.signOutEverywhere(),
            })
          }
        >
          Sign out everywhere
        </Button>
      </header>
      {error && (
        <Banner
          variant="destructive"
          size="sm"
          data-testid="account-sessions-error"
          title={error}
        />
      )}
      {list.state === "loading" && <p className="text-sm">Loading…</p>}
      {list.state === "failed" && (
        <Banner
          variant="neutral"
          size="sm"
          data-testid="account-sessions-unavailable"
          title={`The list of sessions is not available: ${accountErrorMessage(list.error)}`}
        />
      )}
      {list.state === "ready" && (
        <SessionsTable sessions={list.items} ask={ask} api={api} />
      )}
      <ConfirmDialog request={confirming} onClose={() => setConfirming(null)} />
    </section>
  );
}

function SessionsTable({
  sessions,
  ask,
  api,
}: {
  sessions: readonly AccountSession[];
  ask: (request: ConfirmRequest) => void;
  api: AccountApi;
}) {
  return (
    <Table aria-label="Sessions">
      <Table.Header>
        <Table.Row>
          <Table.Head>Device</Table.Head>
          <Table.Head>Place</Table.Head>
          <Table.Head>Last active</Table.Head>
          <Table.Head>Actions</Table.Head>
        </Table.Row>
      </Table.Header>
      <Table.Body>
        {sessions.map((s) => (
          <Table.Row key={s.id} data-testid={`account-session-${s.id}`}>
            <Table.Cell>
              {s.browser} on {s.device}{" "}
              {s.current && <Badge variant="info">This session</Badge>}
            </Table.Cell>
            <Table.Cell>{s.place}</Table.Cell>
            <Table.Cell>{s.last_seen_at}</Table.Cell>
            <Table.Cell>
              {!s.current && (
                <Button
                  size="sm"
                  variant="secondary"
                  data-testid={`account-session-${s.id}-end`}
                  onClick={() =>
                    ask({
                      title: "End this session",
                      description: `The session of ${s.browser} on ${s.device} ends.`,
                      confirmText: "End the session",
                      destructive: true,
                      run: () => api.endSession(s.id),
                    })
                  }
                >
                  End
                </Button>
              )}
            </Table.Cell>
          </Table.Row>
        ))}
      </Table.Body>
    </Table>
  );
}

interface MembershipsSectionProps {
  api: AccountApi;
  /** The host opens a membership (for example, the app's door). Without it, no button shows. */
  onOpen?: (membership: AccountMembership) => void;
}

/** Each org and app the person belongs to, with the role and the cockpit's name for it. */
export function MembershipsSection({ api, onOpen }: MembershipsSectionProps) {
  const load = useCallback(() => api.memberships(), [api]);
  const [list] = useList(load);
  return (
    <section aria-label="Your memberships" className="space-y-3">
      <h3 className="text-base font-semibold">Your memberships</h3>
      {list.state === "loading" && <p className="text-sm">Loading…</p>}
      {list.state === "failed" && (
        <Banner
          variant="destructive"
          size="sm"
          data-testid="account-memberships-error"
          title={accountErrorMessage(list.error)}
        />
      )}
      {list.state === "ready" && list.items.length === 0 && (
        <p className="text-sm" data-testid="account-memberships-empty">
          You are not a member of an org or an app.
        </p>
      )}
      {list.state === "ready" && list.items.length > 0 && (
        <ul className="space-y-1 text-sm">
          {list.items.map((m) => (
            <li
              key={m.scope}
              data-testid={`account-membership-${m.scope}`}
              className="flex items-center gap-2"
            >
              <span>{m.label ?? `${m.scope} (name not listed)`}</span>
              <Badge variant="outline">{m.role_name}</Badge>
              {onOpen && (
                <Button size="sm" variant="ghost" onClick={() => onOpen(m)}>
                  Open
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
