/**
 * The client for an org's settings (`/v1/scopes/{scope}/settings…`). Built on the shared
 * platform request: cookie session, CSRF on every write, server codes passed through by name.
 */
import { checkEnv, withEnv } from "../members/scoped/scope-api";
import type {
  AuditPage,
  Me,
  ScopeEnv,
  ScopeId,
} from "../members/scoped/scope-contract";
import {
  type ClientCode,
  type PlatformClientOptions,
  platformSend,
  SIGN_IN_ENDED_MESSAGE,
  UNEXPECTED_ANSWER_MESSAGE,
} from "../shared/platform-request";
import {
  LOGO_MAX_BYTES,
  LOGO_TYPES,
  type LogoSaved,
  type OrgSettings,
  type SettingChanges,
  SETTINGS_ERROR_CODES,
  type SettingsErrorCode,
} from "./settings-contract";

const KNOWN = new Set<string>(SETTINGS_ERROR_CODES);

const LOGO_TYPE_NAMES = "PNG, JPEG or WebP";
const SVG = "image/svg+xml";
const NO_LOGO_STORE_MESSAGE = "Logos cannot be uploaded on this platform yet.";

/**
 * The reason a logo file cannot be uploaded, or null. SVG is refused by name (a script can hide
 * in an SVG); so is any other type, or a file over the size. The server checks all of it again.
 */
export function logoRefusal(file: {
  type: string;
  size: number;
}): OrgSettingsError | null {
  if (file.type === SVG)
    return new OrgSettingsError("logo_type_refused", null, SVG);
  if (!(LOGO_TYPES as readonly string[]).includes(file.type))
    return new OrgSettingsError("logo_type_refused", null, file.type);
  if (file.size > LOGO_MAX_BYTES)
    return new OrgSettingsError("logo_too_large", null, String(file.size));
  return null;
}

export type SettingsClientCode =
  SettingsErrorCode | ClientCode | "logo_type_refused" | "logo_too_large";

export class OrgSettingsError extends Error {
  readonly code: SettingsClientCode;
  readonly status: number | null;
  /** The server's own code when it is outside the contract (or the HTTP status). */
  readonly raw: string | null;
  /** For `invalid_value`: the field the server refused. */
  readonly field: string | null;

  constructor(
    code: SettingsClientCode,
    status: number | null = null,
    raw: string | null = null,
    field: string | null = null,
  ) {
    super(code);
    this.name = "OrgSettingsError";
    this.code = code;
    this.status = status;
    this.raw = raw;
    this.field = field;
  }
}

const MESSAGES: Record<
  Exclude<SettingsClientCode, "unexpected" | "invalid_value">,
  string
> = {
  sign_in_required: SIGN_IN_ENDED_MESSAGE,
  reauth:
    "Sign in again to change the settings: a change needs a sign-in from the last hour.",
  forbidden: "You do not have the permission to change the settings here.",
  version_conflict:
    "Someone else changed the settings at the same time. Refresh, then try again.",
  unknown_role: "That role is not defined here.",
  unknown_capability: "That capability is not defined here.",
  unknown_scope: "This org does not exist, or you cannot open it.",
  scope_not_open: "This org does not exist, or you cannot open it.",
  above_own_role: "You cannot give a role above your own.",
  last_owner: "This is the last owner. Make someone else an owner first.",
  invite_exists: "This person already has an open invitation.",
  not_member: "This person is not a member here.",
  invite_expired:
    "This invitation has ended. Ask an admin to invite you again.",
  already_member: "You are already a member here.",
  unknown_env:
    "This page did not say which environment to use. Contact your platform team.",
  env_mismatch: "You are signed in to another environment. Sign in again here.",
  base_role_read_only: "The base roles cannot be changed.",
  membership_unavailable:
    "The settings are not available right now. Try again in a few minutes.",
  logo_rejected: "The platform did not accept this image. Use another one.",
  branding_unavailable: NO_LOGO_STORE_MESSAGE,
  logo_upload_unavailable: NO_LOGO_STORE_MESSAGE,
  logo_type_refused: `Use a ${LOGO_TYPE_NAMES} image. An SVG image is never accepted.`,
  logo_too_large: `The image is too large. Use one of at most ${LOGO_MAX_BYTES / 1024} KB.`,
  network: "The platform did not answer. Try again in a few minutes.",
  csrf_missing:
    "Your session is missing its security value. Sign in again, then try again.",
};

/** The sentence for an error from this client (or any other thrown value). */
export function orgSettingsErrorMessage(error: unknown): string {
  if (error instanceof OrgSettingsError) {
    if (error.code === "unexpected") return UNEXPECTED_ANSWER_MESSAGE;
    if (error.code === "invalid_value")
      return `The platform did not accept the value of "${error.field ?? "a field"}". Correct it, then save again.`;
    return MESSAGES[error.code];
  }
  if (error instanceof Error) return error.message;
  return "Unexpected error.";
}

export interface OrgSettingsApi {
  me(scope: ScopeId): Promise<Me>;
  settings(scope: ScopeId): Promise<OrgSettings>;
  save(
    scope: ScopeId,
    changes: SettingChanges,
    expectedVersion: number,
    reason?: string,
  ): Promise<OrgSettings>;
  /** Sends the image to the platform API, which stores it and saves it as the org's logo. */
  uploadLogo(scope: ScopeId, file: File): Promise<LogoSaved>;
  /** One page of the org's activity; `cursor` is the `next` of the page before. */
  audit(scope: ScopeId, cursor?: string): Promise<AuditPage>;
}

export interface OrgSettingsApiOptions extends PlatformClientOptions {
  /** The env every call acts on (`?env=`; settings are per env): required, no default. */
  env: ScopeEnv;
}

export function orgSettingsApi(options: OrgSettingsApiOptions): OrgSettingsApi {
  const env = checkEnv(options.env);
  const path = (scope: ScopeId, rest: string) =>
    withEnv(
      `${options.apiBase}/v1/scopes/${encodeURIComponent(scope)}${rest}`,
      env,
    );
  const send = platformSend(
    options,
    KNOWN,
    (code, status, raw, detail) =>
      new OrgSettingsError(
        code as SettingsClientCode,
        status,
        raw,
        typeof detail?.field === "string" ? detail.field : null,
      ),
  );
  return {
    me: (scope) => send<Me>("GET", path(scope, "/me")),
    settings: (scope) => send<OrgSettings>("GET", path(scope, "/settings")),
    save: (scope, changes, expectedVersion, reason) =>
      send<OrgSettings>("PUT", path(scope, "/settings"), {
        changes,
        expected_version: expectedVersion,
        ...(reason ? { reason } : {}),
      }),
    async uploadLogo(scope, file) {
      const refused = logoRefusal(file);
      if (refused) throw refused;
      return send<LogoSaved>("PUT", path(scope, "/settings/logo"), file);
    },
    audit: (scope, cursor) =>
      send<AuditPage>(
        "GET",
        path(
          scope,
          `/audit${cursor ? `?${new URLSearchParams({ cursor }).toString()}` : ""}`,
        ),
      ),
  };
}
