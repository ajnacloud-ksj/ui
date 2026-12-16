import { type FormEvent, useCallback, useEffect, useId, useState } from "react";

import { Badge } from "@/components/badge";
import { Banner } from "@/components/banner";
import { Button } from "@/components/button";
import { CopyButton } from "@/components/copy-button";
import { Input } from "@/components/input";

import {
  DNS_NOTE,
  domainsErrorMessage,
  domainState,
  ENDED,
  MOVING,
} from "./domain-status";
import type { DomainsApi } from "./domains-api";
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
      <div className="flex flex-wrap items-center gap-2">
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
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [sending, setSending] = useState(false);

  // One read of the app's rows; the returned function stops a late answer from landing after
  // the card is gone (the person picker's pattern).
  const fetchRows = useCallback(() => {
    let live = true;
    api.list().then(
      (found) => {
        if (!live) return;
        setRows(found);
        setError(null);
      },
      (e: unknown) => live && setError(domainsErrorMessage(e)),
    );
    return () => {
      live = false;
    };
  }, [api]);
  useEffect(fetchRows, [fetchRows]);

  const { live, ended } = current(rows ?? []);
  const moving = live !== undefined && MOVING.has(live.status);
  useEffect(() => {
    if (!moving) return;
    let stop: (() => void) | undefined;
    const timer = setInterval(() => {
      stop?.();
      stop = fetchRows();
    }, refreshMs);
    return () => {
      clearInterval(timer);
      stop?.();
    };
  }, [moving, fetchRows, refreshMs]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim()) return;
    setSending(true);
    api
      .request(name)
      .then(
        (row) => {
          setRows((prev) => [row, ...(prev ?? [])]);
          setName("");
          setError(null);
        },
        (e: unknown) => setError(domainsErrorMessage(e)),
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
          title={error}
          data-testid="custom-domain-error"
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
