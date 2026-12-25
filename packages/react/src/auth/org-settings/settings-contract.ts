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

/**
 * `PUT /v1/scopes/{scope}/settings/logo` (body: the image, §14c "Logo upload, FINAL"). The
 * platform API stores and serves the logo; the browser never writes to storage. The upload
 * saves the logo itself: the answer carries the new version.
 */
export interface LogoSaved {
  logo_url: string;
  version: number;
}

/** The image types and the size a logo may have (§14c); the server checks both again. */
export const LOGO_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;
export const LOGO_MAX_BYTES = 262_144;

/**
 * The §14a codes, plus those of the settings routes. `branding_unavailable` (503): this platform
 * has no logo store; `logo_upload_unavailable` is the cockpit's earlier name for it.
 */
export const SETTINGS_ERROR_CODES = [
  ...SCOPE_ERROR_CODES,
  "invalid_value",
  "logo_rejected",
  "branding_unavailable",
  "logo_upload_unavailable",
] as const;
export type SettingsErrorCode = (typeof SETTINGS_ERROR_CODES)[number];
