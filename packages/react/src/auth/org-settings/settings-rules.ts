/**
 * The pure rules of Org settings. The server checks every value again; the screen names a
 * problem before sending and never changes a value to make it pass.
 */
import {
  type OrgSettings,
  SETTING_SOURCES,
  type SettingChanges,
  type SettingField,
} from "./settings-contract";

/** The longest org name the screen accepts (the server has its own limit). */
export const DISPLAY_NAME_MAX = 80;
const HEX_COLOR = /^#[0-9a-f]{6}$/i;

/** The draft the form holds: every writable value as typed. */
export interface SettingsDraft {
  display_name: string;
  primary_color: string;
  require_authenticator: boolean;
}

export function draftOf(settings: OrgSettings): SettingsDraft {
  return {
    display_name: settings.values.display_name,
    primary_color: settings.values.primary_color,
    require_authenticator: settings.values.require_authenticator,
  };
}

export interface FieldProblem {
  field: SettingField;
  message: string;
}

/** Every value the server would refuse, by field. */
export function draftProblems(draft: SettingsDraft): FieldProblem[] {
  const problems: FieldProblem[] = [];
  const name = draft.display_name.trim();
  if (name === "")
    problems.push({ field: "display_name", message: "Enter the org name." });
  else if (name.length > DISPLAY_NAME_MAX)
    problems.push({
      field: "display_name",
      message: `Use at most ${DISPLAY_NAME_MAX} characters for the org name.`,
    });
  if (!HEX_COLOR.test(draft.primary_color))
    problems.push({
      field: "primary_color",
      message: "Enter the colour as # and six hexadecimal digits.",
    });
  return problems;
}

/** Only what the draft changes, so a save never rewrites an unchanged value. */
export function changesOf(
  settings: OrgSettings,
  draft: SettingsDraft,
): SettingChanges {
  const changes: SettingChanges = {};
  const name = draft.display_name.trim();
  if (name !== settings.values.display_name) changes.display_name = name;
  if (
    draft.primary_color.toLowerCase() !==
    settings.values.primary_color.toLowerCase()
  )
    changes.primary_color = draft.primary_color.toLowerCase();
  if (draft.require_authenticator !== settings.values.require_authenticator)
    changes.require_authenticator = draft.require_authenticator;
  return changes;
}

/** The fields whose source the server did not name, or named outside the contract. */
export function unknownSources(settings: OrgSettings): SettingField[] {
  const known = new Set<string>(SETTING_SOURCES);
  const fields: SettingField[] = [
    "display_name",
    "primary_color",
    "logo_url",
    "door_host",
    "require_authenticator",
  ];
  return fields.filter((f) => !known.has(String(settings.source?.[f])));
}

/** The change summary for a confirmation, one part per field. */
export function describeChanges(changes: SettingChanges): string {
  const parts: string[] = [];
  if (changes.display_name !== undefined)
    parts.push(`the name becomes "${changes.display_name}"`);
  if (changes.primary_color !== undefined)
    parts.push(`the colour becomes ${changes.primary_color}`);
  if (changes.require_authenticator !== undefined)
    parts.push(
      changes.require_authenticator
        ? "every member must use an authenticator"
        : "members no longer must use an authenticator",
    );
  if (changes.logo_url !== undefined)
    parts.push(
      changes.logo_url === "" ? "the org logo is removed" : "the logo changes",
    );
  return parts.length ? `${parts.join("; ")}.` : "Nothing changes.";
}
