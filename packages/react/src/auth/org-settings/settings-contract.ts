/**
 * Org settings' shapes (roles doc §14c "Exact shapes", design §2). The scope is an org's,
 * received from `GET /v1/scopes`; `settings.write` on it shows the changes.
 */
import { SCOPE_ERROR_CODES } from "../members/scoped/scope-contract";

/** The settings an org admin can change. `door_host` is shown, never written. */
export const WRITABLE_FIELDS = [
  "display_name",
  "primary_color",
  "logo_url",
  "require_authenticator",
] as const;
export type WritableField = (typeof WRITABLE_FIELDS)[number];
export type SettingField = WritableField | "door_host";

export interface OrgSettingsValues {
  display_name: string;
  primary_color: string;
  logo_url: string | null;
  door_host: string;
  require_authenticator: boolean;
}

/** Where a value comes from: the org's own value, the onboarding value, or the default. */
export const SETTING_SOURCES = ["org", "onboarding", "default"] as const;
export type SettingSource = (typeof SETTING_SOURCES)[number];

/** `GET /v1/scopes/{scope}/settings`, and the answer of a save. */
export interface OrgSettings {
  version: number;
  values: OrgSettingsValues;
  source: Record<SettingField, SettingSource>;
}

/**
 * A change. A value of `""` clears the org's own value, so the field goes back to the onboarding
 * value or the default.
 */
export type SettingChanges = Partial<{
  display_name: string;
  primary_color: string;
  logo_url: string;
  require_authenticator: boolean;
}>;

/** `POST /v1/scopes/{scope}/settings/logo-upload`. */
export interface LogoUpload {
  upload_url: string;
  public_url: string;
  expires_in: number;
  max_bytes: number;
  allowed_types: string[];
}

/** The §14a codes, plus the two of the settings routes. */
export const SETTINGS_ERROR_CODES = [
  ...SCOPE_ERROR_CODES,
  "invalid_value",
  "logo_rejected",
] as const;
export type SettingsErrorCode = (typeof SETTINGS_ERROR_CODES)[number];
