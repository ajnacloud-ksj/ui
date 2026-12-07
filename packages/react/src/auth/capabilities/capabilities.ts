/**
 * "May this person do X", and the sentence for a 403 `forbidden` naming X — one copy for every
 * app (ui#51).
 *
 * Ajna roles release: access comes from the capabilities of a person's membership record, never
 * from a role name. `GET /v1/auth/me` (with `X-Tenant-ID`) answers `capabilities: [...]`. The
 * backend gates every route on the same names; the page only hides what the backend would refuse.
 *
 * No fallback: an absent set holds nothing, and an unknown capability gets the generic sentence.
 * Text from the server is never shown: only the known subjects below are.
 */

/** Subjects for "You don't have access to <subject>.", keyed by capability name. */
export type CapabilitySubjects = Readonly<Record<string, string>>;

/**
 * The platform capabilities (ajna-cloud-sdk base roles) that apps name on their own pages, with
 * what each lets a person reach. The same words in every app; an app cannot change them.
 */
export const PLATFORM_CAPABILITY_SUBJECTS: CapabilitySubjects = Object.freeze({
  "scope.read": "this organisation's data",
  "data.write": "changing this data",
  "data.export": "exporting data",
  "data.import": "importing data",
  "audit.read": "the activity history",
  "settings.write": "changing settings",
  "members.read": "the member list",
  "scope.delete": "deleting this organisation's data",
});

const GENERIC_SUBJECT = "this action";

/** Does this set hold the capability? An absent set holds nothing (no fallback). */
export function hasCapability(
  capabilities: readonly string[] | null | undefined,
  capability: string,
): boolean {
  return Array.isArray(capabilities) && capabilities.includes(capability);
}

function subjectIn(subjects: CapabilitySubjects | undefined, key: string) {
  if (!subjects || !Object.prototype.hasOwnProperty.call(subjects, key)) {
    return null;
  }
  const subject: unknown = subjects[key];
  return typeof subject === "string" && subject !== "" ? subject : null;
}

/**
 * The "you don't have access" sentence for a 403 `forbidden` naming `capability` (any value
 * from the server; a non-string or unknown name gets the generic sentence). `appSubjects` names
 * the app's own `app.*` capabilities; the platform wording wins for a platform capability.
 */
export function forbiddenMessage(
  capability: unknown,
  appSubjects?: CapabilitySubjects,
): string {
  const subject =
    typeof capability === "string"
      ? (subjectIn(PLATFORM_CAPABILITY_SUBJECTS, capability) ??
        subjectIn(appSubjects, capability) ??
        GENERIC_SUBJECT)
      : GENERIC_SUBJECT;
  return `You don't have access to ${subject}. Ask an admin of your organisation if you need it.`;
}
