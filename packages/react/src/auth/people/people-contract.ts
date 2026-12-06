/**
 * The app's people (roles contracts 7 and 8, design doc §14i): `GET /v1/people` on the app's own API,
 * for the app's own scope (the app's `X-Tenant-ID`): its active members and pending invitees, with no roles. The
 * caller stores the `sub`, never the name: a name can change, the sub does not.
 */

/**
 * One member of the app's scope. `email` is present only for a `members.read` holder.
 * `pending: true` (contract 8) is an invitee who has not signed in yet: the name is then the
 * email's local part (for example "ann.lee").
 */
export interface Person {
  sub: string;
  display_name: string;
  email?: string;
  pending?: boolean;
}

/** The codes `GET /v1/people` answers. `people_unavailable` (503) is its own named state. */
export const PEOPLE_ERROR_CODES = ["people_unavailable", "forbidden"] as const;
export type PeopleErrorCode = (typeof PEOPLE_ERROR_CODES)[number];
