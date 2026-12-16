import {
  type FormEvent,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { Badge } from "@/components/badge";
import { Banner } from "@/components/banner";
import { Button } from "@/components/button";
import { CopyButton } from "@/components/copy-button";
import { Input } from "@/components/input";

import {
  DNS_NOTE,
  domainsErrorMessage,
  domainsErrorReference,
  domainState,
  ENDED,
  MOVING,
} from "./domain-status";
import { type DomainsApi, DomainsError } from "./domains-api";
import type { DomainRecord, DomainRow } from "./domains-contract";

export interface CustomDomainCardProps {
  api: DomainsApi;
  /** The session holds `settings.write` in the app's scope: only then is the form offered. */
  canRequest: boolean;
  /** How often a row the platform still moves is read again, in ms. @default 60000 */
  refreshMs?: number;
  /** The example in the field's hint. @default "app.example.com" */
  example?: string;
}

/** Failed reads in a row after which the card stops reading (the person reloads the page). */
const MAX_FAILED_READS = 6;

/** The codes that mean the person's session is over. */
const SESSION_ENDED: ReadonlySet<string> = new Set([
  "person_session_required",
  "sign_in_required",
  "relay_person_token_not_for_app",
  "csrf_missing",
]);

const PURPOSE: Readonly<Record<string, string>> = {
  validation: "Proves the name for the certificate",
  routing: "Sends visitors to the app",
};

/** The row the page is about: the newest one that has not ended, else the newest ended one. */
function current(rows: DomainRow[]): { live?: DomainRow; ended?: DomainRow } {
  const live = rows.find((r) => !ENDED.has(r.status));
  return live ? { live } : { ended: rows[0] };
}

function RecordLine({ record }: { record: DomainRecord }) {
  return (
    <div
      className="grid gap-1 rounded-md border p-3 text-sm"
      data-testid={`custom-domain-record-${record.purpose}`}
    >
      <div className="text-muted-foreground">
        {PURPOSE[record.purpose] ?? record.purpose}
      </div>
      <div>
        Type: <strong>{record.type}</strong>
      </div>
      <div className="flex items-center gap-2 break-all">
        Name: <code>{record.name}</code>
        <CopyButton value={record.name} copyLabel="Copy the name" />
      </div>
      <div className="flex items-center gap-2 break-all">
        Value: <code>{record.value}</code>
        <CopyButton value={record.value} copyLabel="Copy the value" />
      </div>
    </div>
  );
}

function RowView({ row }: { row: DomainRow }) {
  const state = domainState(row);
  return (
    <div className="space-y-3" data-testid="custom-domain-row">
      <div
        className="flex flex-wrap items-center gap-2"
        aria-live="polite"
        data-testid="custom-domain-state"
      >
        <strong data-testid="custom-domain-name">
          {row.domain_unicode || row.domain}
        </strong>
        <Badge variant={state.tone} data-testid="custom-domain-status">
          {state.label}
        </Badge>
      </div>
      <p className="text-sm" data-testid="custom-domain-sentence">
        {state.sentence}
      </p>
      {state.reference && (
        <p
          className="text-muted-foreground text-xs"
          data-testid="custom-domain-reference"
          data-code={state.reference}
        >
          Reference: <code>{state.reference}</code>
        </p>
      )}
      {row.records.length > 0 && row.status !== "active" && (
        <Banner
          variant="warning"
          title="Add these DNS records"
          description={DNS_NOTE}
        />
      )}
      {row.records.length > 0 && (
        <div className="grid gap-2" data-testid="custom-domain-records">
          {row.records.map((r) => (
            <RecordLine key={`${r.purpose}-${r.name}`} record={r} />
          ))}
        </div>
      )}
      {row.checked_at && (
        <p className="text-muted-foreground text-xs">
          Last checked by the platform: {row.checked_at}
        </p>
      )}
    </div>
  );
}

export function CustomDomainCard({
  api,
  canRequest,
  refreshMs = 60_000,
  example = "app.example.com",
}: CustomDomainCardProps) {
  const fieldId = useId();
  const [rows, setRows] = useState<DomainRow[] | null>(null);
  const [error, setError] = useState<{
    message: string;
    reference: string;
    /** The session is over: a session code whose one refresh did not fail for a moment. */
    ended: boolean;
  } | null>(null);
  // Consecutive failed reads: each one doubles the wait; MAX_FAILED_READS stop the reads.
  const [failures, setFailures] = useState(0);
  // Completed reads: each one (good or failed) re-arms the next timer, so a row that keeps
  // moving with nothing else changing (waiting for DNS) is still read again.
  const [reads, setReads] = useState(0);
  // The api is held in a ref: a host may build it inline (`api={domainsApi({...})}`), a new object
  // on every render, and keying the reads on it would read again on every render, forever. The
  // card reads on mount and while a row moves; a host that changes org remounts it (key).
  const apiRef = useRef(api);
  useLayoutEffect(() => {
    apiRef.current = api;
  });
  const fail = (e: unknown) =>
    setError({
      message: domainsErrorMessage(e),
      reference: domainsErrorReference(e),
      ended:
        SESSION_ENDED.has(domainsErrorReference(e)) &&
        !(e instanceof DomainsError && e.refresh === "failed"),
    });
  const [name, setName] = useState("");
  const [sending, setSending] = useState(false);

  // One read of the app's rows; the returned function stops a late answer from landing after
  // the card is gone (the person picker's pattern).
  const fetchRows = useCallback(() => {
    let live = true;
    apiRef.current.list().then(
      (found) => {
        if (!live) return;
        setRows(found);
        setError(null);
        setFailures(0);
        setReads((n) => n + 1);
      },
      (e: unknown) => {
        if (!live) return;
        fail(e);
        setFailures((n) => n + 1);
        setReads((n) => n + 1);
      },
    );
    return () => {
      live = false;
    };
    // reads apiRef: never keyed on api (see above)
  }, []);
  useEffect(fetchRows, [fetchRows]);

  const { live, ended } = current(rows ?? []);
  // The reads stop when the session has ended (polling with a dead session only repeats the same
  // refusal) or after MAX_FAILED_READS failed reads in a row; a failed read for a moment (a
  // refresh that "failed", the platform not answering) waits twice as long before the next one.
  const stopped = (error?.ended ?? false) || failures >= MAX_FAILED_READS;
  const moving = live !== undefined && MOVING.has(live.status) && !stopped;
  const delay = refreshMs * 2 ** failures;
  useEffect(() => {
    if (!moving) return;
    let stop: (() => void) | undefined;
    const timer = setTimeout(() => {
      stop = fetchRows();
    }, delay);
    return () => {
      clearTimeout(timer);
      stop?.();
    };
  }, [moving, fetchRows, delay, reads]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim()) return;
    setSending(true);
    apiRef.current
      .request(name)
      .then(
        (row) => {
          setRows((prev) => [row, ...(prev ?? [])]);
          setName("");
          setError(null);
        },
        (e: unknown) => fail(e),
      )
      .finally(() => setSending(false));
  };

  return (
    <section
      className="space-y-4"
      aria-label="Custom domain"
      data-testid="custom-domain-card"
    >
      <div>
        <h3 className="font-semibold">Custom domain</h3>
        <p className="text-muted-foreground text-sm">
          Open this app at a name in your own domain. The platform team approves
          each name.
        </p>
      </div>
      {error && (
        <Banner
          variant="destructive"
          title={error.message}
          description={
            error.reference ? `Reference: ${error.reference}` : undefined
          }
          data-testid="custom-domain-error"
          data-code={error.reference || undefined}
        />
      )}
      {rows === null && !error && <p className="text-sm">Loading…</p>}
      {live && <RowView row={live} />}
      {!live && ended && <RowView row={ended} />}
      {rows !== null && !live && canRequest && (
        <form className="flex flex-wrap items-end gap-2" onSubmit={submit}>
          <div className="grid gap-1">
            <label htmlFor={fieldId} className="text-sm">
              Domain name (for example, {example})
            </label>
            <Input
              id={fieldId}
              value={name}
              onChange={(e) => setName((e.target as HTMLInputElement).value)}
              autoComplete="off"
              spellCheck={false}
              data-testid="custom-domain-input"
            />
          </div>
          <Button
            type="submit"
            disabled={sending || !name.trim()}
            data-testid="custom-domain-submit"
          >
            Ask for this name
          </Button>
        </form>
      )}
      {rows !== null && !live && !canRequest && (
        <p className="text-sm" data-testid="custom-domain-admin-only">
          Your organisation's admin for this app can ask for a custom name here.
        </p>
      )}
    </section>
  );
}
