/**
 * The client for the app's people (`GET /v1/people`). Built on the shared platform request: the
 * cookie session, server codes passed through by name. Every call names the app's tenant
 * (`X-Tenant-ID`): the list is the app's own scope, never another org's.
 */
import {
  type ClientCode,
  type PlatformClientOptions,
  type PlatformFetch,
  platformSend,
  SIGN_IN_ENDED_MESSAGE,
} from "../shared/platform-request";
import {
  PEOPLE_ERROR_CODES,
  type PeopleErrorCode,
  type Person,
} from "./people-contract";

const KNOWN = new Set<string>(PEOPLE_ERROR_CODES);

export type PeopleClientCode = PeopleErrorCode | ClientCode | "tenant_missing";

export class PeopleError extends Error {
  /** A contract code, "network" (no answer) or "unexpected" (an answer outside the contract). */
  readonly code: PeopleClientCode;
  readonly status: number | null;
  /** The server's own code when it is outside the contract (or what was wrong). */
  readonly raw: string | null;

  constructor(
    code: PeopleClientCode,
    status: number | null = null,
    raw: string | null = null,
  ) {
    super(code);
    this.name = "PeopleError";
    this.code = code;
    this.status = status;
    this.raw = raw;
  }
}

const MESSAGES: Record<PeopleClientCode, string> = {
  sign_in_required: SIGN_IN_ENDED_MESSAGE,
  people_unavailable:
    "The list of people is not available now. Try again later.",
  forbidden: "You do not have the permission to see the people here.",
  tenant_missing:
    "This page did not say which organisation's people to list. Contact your platform team.",
  network: "The platform did not answer. Check your connection and try again.",
  csrf_missing: "Your session is missing its security value. Reload the page.",
  unexpected: "Unexpected answer from the platform.",
};

/** The sentence for an error: a contract code's own, or the unexpected code named. */
export function peopleErrorMessage(error: unknown): string {
  if (error instanceof PeopleError) {
    if (error.code === "unexpected" && error.raw)
      return `Unexpected answer from the platform (${error.raw}).`;
    return MESSAGES[error.code];
  }
  return MESSAGES.unexpected;
}

export interface PeopleApi {
  /** The app's active members (no roles). */
  people(): Promise<Person[]>;
}

export interface PeopleApiOptions extends PlatformClientOptions {
  /** The app's tenant id, sent as `X-Tenant-ID` on every call. Required, no default. */
  tenant: string;
}

function isPerson(value: unknown): value is Person {
  if (typeof value !== "object" || value === null) return false;
  const p = value as Record<string, unknown>;
  return (
    typeof p.sub === "string" &&
    p.sub !== "" &&
    typeof p.display_name === "string" &&
    (p.email === undefined || typeof p.email === "string") &&
    (p.pending === undefined || typeof p.pending === "boolean")
  );
}

/** The answer's people, each checked: one person outside the contract refuses the whole list. */
export function readPeople(body: unknown): Person[] {
  const list =
    typeof body === "object" && body !== null
      ? (body as Record<string, unknown>).people
      : undefined;
  if (!Array.isArray(list))
    throw new PeopleError("unexpected", 200, "no people list");
  if (!list.every(isPerson))
    throw new PeopleError("unexpected", 200, "a person outside the contract");
  return list.map((p) => ({
    sub: p.sub,
    display_name: p.display_name,
    ...(p.email === undefined ? {} : { email: p.email }),
    ...(p.pending === true ? { pending: true } : {}),
  }));
}

export function peopleApi(options: PeopleApiOptions): PeopleApi {
  const tenant = (options.tenant ?? "").trim();
  if (!tenant) throw new PeopleError("tenant_missing");
  const base: PlatformFetch =
    options.fetch ?? ((url, init) => fetch(url, init));
  const withTenant: PlatformFetch = (url, init = {}) => {
    const headers = new Headers(init.headers);
    headers.set("X-Tenant-ID", tenant);
    return base(url, { ...init, headers });
  };
  const send = platformSend(
    { ...options, fetch: withTenant },
    KNOWN,
    (code, status, raw) =>
      new PeopleError(code as PeopleClientCode, status, raw),
  );
  return {
    async people() {
      return readPeople(
        await send<unknown>("GET", `${options.apiBase}/v1/people`),
      );
    },
  };
}
