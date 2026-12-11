import { useCallback, useEffect, useId, useState } from "react";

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
 * The recorded sign-ins: end one. Each end is confirmed and recorded by the server. Sign out
 * everywhere is in the Sign-in card, so it shows even when a host shows no session list.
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
      <h3 className="text-base font-semibold">Where you are signed in</h3>
      {error && (
        <Banner
          variant="destructive"
          size="sm"
          data-testid="account-session-end-error"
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
                      testId: "account-confirm",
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

/** A role name as people read it ("owner" → "Owner"), as on the Members page. */
function word(text: string): string {
  return text ? text[0].toUpperCase() + text.slice(1) : text;
}

/**
 * "Where you are a member" (the board): each org and app, its kind, and the role in it, with the
 * cockpit's name for it. The owner line shows only when the person owns an organisation.
 */
export function MembershipsSection({ api, onOpen }: MembershipsSectionProps) {
  const id = useId();
  const load = useCallback(() => api.memberships(), [api]);
  const [list] = useList(load);
  const ownsAnOrg =
    list.state === "ready" &&
    list.items.some((m) => m.kind === "org" && m.role_name === "owner");
  return (
    <section
      aria-labelledby={`${id}-places`}
      className="flex flex-col gap-3 rounded-ajna-lg border border-ajna-border bg-ajna-card p-5"
    >
      <h2 id={`${id}-places`} className="m-0 text-base font-semibold">
        Where you are a member
      </h2>
      <p className="m-0 text-sm text-ajna-muted-foreground">
        Your role in each place decides what you can see and do there.
      </p>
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
        <ul aria-label="Your memberships" className="m-0 list-none p-0">
          {list.items.map((m) => (
            <li
              key={m.scope}
              data-testid={`account-membership-${m.scope}`}
              className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-ajna-border py-3 text-sm first:border-t-0"
            >
              <div className="flex min-w-0 flex-[1_1_12rem] flex-wrap items-center gap-2">
                <span className="font-semibold">
                  {m.label ?? `${m.scope} (name not listed)`}
                </span>
                <Badge variant="outline">
                  {m.kind === "org"
                    ? "Organisation"
                    : m.kind === "app"
                      ? "App"
                      : "Platform"}
                </Badge>
              </div>
              <span>
                <span className="text-ajna-muted-foreground">Role: </span>
                <strong>{word(m.role_name)}</strong>
              </span>
              {onOpen && (
                <Button size="sm" variant="ghost" onClick={() => onOpen(m)}>
                  Open
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {ownsAnOrg && (
        <p className="m-0 text-sm text-ajna-muted-foreground">
          An organisation owner is a member of every app automatically.
        </p>
      )}
    </section>
  );
}
