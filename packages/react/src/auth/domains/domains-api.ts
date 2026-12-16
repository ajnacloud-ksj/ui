/**
 * The client for the app's custom-domain requests: `GET` and `POST {apiBase}/v1/domain-requests`
 * on the app's own backend (the SDK relay forwards them to the cockpit with the session's
 * server-held ID token). Built on the shared platform request: the cookie session, CSRF on the
 * write, server codes passed through by name. Every call names the app's tenant (`X-Tenant-ID`):
 * the relay sends that org, never one from the page.
 */
import { refreshUnlessIdle } from "../session/bff-signin";
import {
  type ClientCode,
  type PlatformClientOptions,
  type PlatformFetch,
  platformSend,
} from "../shared/platform-request";
import {
  DOMAIN_STATUSES,
  type DomainRecord,
  type DomainRow,
  DOMAINS_ERROR_CODES,
  type DomainsErrorCode,
} from "./domains-contract";

const KNOWN = new Set<string>(DOMAINS_ERROR_CODES);
const STATUSES = new Set<string>(DOMAIN_STATUSES);

export type DomainsClientCode =
  DomainsErrorCode | ClientCode | "tenant_missing";

export class DomainsError extends Error {
  readonly code: DomainsClientCode;
  readonly status: number | null;
  /** The server's own code when it is outside the contract (or what was wrong). */
  readonly raw: string | null;
  /** What the one session refresh answered on a 401, when it ran. */
  readonly refresh: "refreshed" | "refused" | "failed" | null;

  constructor(
    code: DomainsClientCode,
    status: number | null = null,
    raw: string | null = null,
    refresh: "refreshed" | "refused" | "failed" | null = null,
  ) {
    super(code);
    this.name = "DomainsError";
    this.code = code;
    this.status = status;
    this.raw = raw;
    this.refresh = refresh;
  }
}

export interface DomainsApi {
  /** This app's rows for the tenant's org and this env, newest first. */
  list(): Promise<DomainRow[]>;
  /** Ask for `domain`; answers the new row. */
  request(domain: string): Promise<DomainRow>;
}

export interface DomainsApiOptions extends PlatformClientOptions {
  /** The app's tenant id, sent as `X-Tenant-ID` on every call. Required, no default. */
  tenant: string;
}

const TEXT_FIELDS = [
  "id",
  "domain",
  "domain_unicode",
  "kind",
  "shape",
  "status_code",
  "dns_mode",
  "requested_role",
  "requested_at",
  "approved_at",
  "active_at",
  "checked_at",
] as const;

function isRecord(value: unknown): value is DomainRecord {
  if (typeof value !== "object" || value === null) return false;
  const r = value as Record<string, unknown>;
  return ["type", "name", "value", "purpose"].every(
    (k) => typeof r[k] === "string",
  );
}

/** One row, checked: a row outside the contract refuses the whole answer. */
export function readRow(value: unknown): DomainRow {
  if (typeof value !== "object" || value === null)
    throw new DomainsError("unexpected", 200, "not a row");
  const r = value as Record<string, unknown>;
  if (!TEXT_FIELDS.every((k) => typeof r[k] === "string") || r.id === "")
    throw new DomainsError("unexpected", 200, "a row outside the contract");
  if (typeof r.status !== "string" || !STATUSES.has(r.status))
    throw new DomainsError(
      "unexpected",
      200,
      `an unknown status ${String(r.status)}`,
    );
  if (!Array.isArray(r.records) || !r.records.every(isRecord))
    throw new DomainsError("unexpected", 200, "records outside the contract");
  const row: Record<string, unknown> = {};
  for (const k of TEXT_FIELDS) row[k] = r[k];
  return {
    ...(row as Omit<DomainRow, "status" | "records">),
    status: r.status as DomainRow["status"],
    records: (r.records as DomainRecord[]).map((x) => ({
      type: x.type,
      name: x.name,
      value: x.value,
      purpose: x.purpose,
    })),
  };
}

/** The answer's rows, each checked. */
export function readRows(body: unknown): DomainRow[] {
  const list =
    typeof body === "object" && body !== null
      ? (body as Record<string, unknown>).domains
      : undefined;
  if (!Array.isArray(list))
    throw new DomainsError("unexpected", 200, "no domains list");
  return list.map(readRow);
}

export function domainsApi(options: DomainsApiOptions): DomainsApi {
  const tenant = (options.tenant ?? "").trim();
  if (!tenant) throw new DomainsError("tenant_missing");
  const base: PlatformFetch =
    options.fetch ?? ((url, init) => fetch(url, init));
  const withTenant: PlatformFetch = (url, init = {}) => {
    const headers = new Headers(init.headers);
    headers.set("X-Tenant-ID", tenant);
    return base(url, { ...init, headers });
  };
  // An expired session is renewed once, with the session module's idle-aware refresh (an
  // idle-ended session is never renewed by a background read), unless the host gives another:
  // a Settings page left open while a name waits for its DNS records must not end on the
  // session's short lifetime.
  const send = platformSend(
    {
      ...options,
      fetch: withTenant,
      refresh: options.refresh ?? refreshUnlessIdle,
    },
    KNOWN,
    (code, status, raw, detail) => {
      const r = detail?.session_refresh;
      return new DomainsError(
        code as DomainsClientCode,
        status,
        raw,
        r === "refreshed" || r === "refused" || r === "failed" ? r : null,
      );
    },
  );
  const url = `${options.apiBase}/v1/domain-requests`;
  return {
    async list() {
      return readRows(await send<unknown>("GET", url));
    },
    async request(domain: string) {
      return readRow(
        await send<unknown>("POST", url, { domain: domain.trim() }),
      );
    },
  };
}
