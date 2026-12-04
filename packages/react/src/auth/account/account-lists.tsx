import { useState } from "react";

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

interface SessionsSectionProps {
  api: AccountApi;
  sessions: readonly AccountSession[];
  onChanged: () => void;
}

/** Each recorded sign-in; end one, or all. Both are confirmed and recorded. */
export function SessionsSection({
  api,
  sessions,
  onChanged,
}: SessionsSectionProps) {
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
        onChanged();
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
      <ConfirmDialog request={confirming} onClose={() => setConfirming(null)} />
    </section>
  );
}

interface MembershipsSectionProps {
  memberships: readonly AccountMembership[];
  /** The host opens a membership (for example, the app's door). Without it, no button shows. */
  onOpen?: (membership: AccountMembership) => void;
}

/** Each org and app the person belongs to, with the role, as the server lists them. */
export function MembershipsSection({
  memberships,
  onOpen,
}: MembershipsSectionProps) {
  return (
    <section aria-label="Your memberships" className="space-y-3">
      <h3 className="text-base font-semibold">Your memberships</h3>
      {memberships.length === 0 ? (
        <p className="text-sm" data-testid="account-memberships-empty">
          You are not a member of an org or an app.
        </p>
      ) : (
        <ul className="space-y-1 text-sm">
          {memberships.map((m) => (
            <li
              key={m.scope}
              data-testid={`account-membership-${m.scope}`}
              className="flex items-center gap-2"
            >
              <span>{m.label}</span>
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
