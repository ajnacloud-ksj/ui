import type { ActivityItem } from "@/components/activity-log";

import type { AuditEntry, Membership, ScopeId } from "./scope-contract";

export interface MembershipActivityContext {
  /** The members the screen holds: a person is named by the email on their record. A screen
   *  that does not read the members (Org settings) leaves it out: then a person is "A member",
   *  with the id in the details. */
  members?: readonly Membership[];
  /** The name of a scope for people, for example "Organisation" or an app's name. */
  where: (scope: ScopeId) => string | undefined;
}

const GONE = "a person who is not a member now";

function word(value: unknown): string {
  const text = String(value ?? "");
  return text ? text[0].toUpperCase() + text.slice(1) : "";
}

function shown(value: unknown): string {
  if (value === null || value === undefined) return "nothing";
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

type Say = (who: string, whom: string, e: AuditEntry) => string;

/** The audit actions the cockpit writes (memberships/service.py, settings.py), in words. */
const SENTENCES: Readonly<Record<string, Say>> = {
  "member.invite": (who, whom, e) =>
    e.after?.role_name
      ? `${who} invited ${whom} as ${word(e.after.role_name)}.`
      : `${who} invited ${whom}.`,
  "member.invite_resend": (who, whom) =>
    `${who} sent the invitation to ${whom} again.`,
  "member.invite_expired": (_who, whom) => `The invitation to ${whom} ended.`,
  "member.accept": (who) => `${who} accepted the invitation.`,
  "member.role": (who, whom, e) =>
    `${who} changed the role of ${whom} from ${word(e.before?.role_name)} to ${word(e.after?.role_name)}.`,
  "member.suspend": (who, whom) => `${who} suspended ${whom}.`,
  "member.resume": (who, whom) => `${who} resumed ${whom}.`,
  "member.remove": (who, whom) => `${who} removed ${whom}.`,
  "role.define": (who, _whom, e) =>
    `${who} ${e.before ? "changed" : "created"} the role ${e.target ?? ""}.`,
  "settings.write": (who, _whom, e) =>
    `${who} changed the settings ${(e.target ?? "").split(",").join(", ")}.`,
  "settings.logo": (who) => `${who} changed the logo.`,
};

/** Actions whose target is a person (a sub), not a role or setting name. */
const PERSON_TARGET = (action: string) => action.startsWith("member.");

function details(e: AuditEntry): ActivityItem["details"] {
  if (e.action === "member.role")
    return [
      {
        label: "Role",
        value: `${word(e.before?.role_name)} to ${word(e.after?.role_name)}`,
      },
    ];
  if (e.action === "settings.write" && e.before && e.after)
    return (e.target ?? "")
      .split(",")
      .filter(Boolean)
      .map((field) => ({
        label: field,
        value: `${shown(e.before?.[field])} to ${shown(e.after?.[field])}`,
      }));
  return undefined;
}

/**
 * The scope's audit entries as Activity items: one sentence each, in words, with the person
 * named by the email on their member record. An action outside the list is shown by its name.
 * No `outcome`: the cockpit's audit holds only the changes that happened.
 */
export function membershipActivity(
  entries: readonly AuditEntry[],
  context: MembershipActivityContext,
): ActivityItem[] {
  const known = context.members;
  const email = new Map((known ?? []).map((m) => [m.sub, m.email]));
  const person = (sub: string) => email.get(sub) ?? (known ? GONE : "a member");
  return entries.map((e, index) => {
    // A sentence starts with the actor: an email stays as written, "a member" gets a capital.
    const who = !e.actor
      ? "The platform"
      : email.has(e.actor)
        ? person(e.actor)
        : word(person(e.actor));
    const whom = e.target && PERSON_TARGET(e.action) ? person(e.target) : "";
    const say = SENTENCES[e.action];
    const sentence = say
      ? say(who, whom, e)
      : `${who}: ${e.action}${whom ? `, for ${whom}` : ""}.`;
    const ids = [
      e.actor,
      PERSON_TARGET(e.action) ? e.target : undefined,
    ].filter((id): id is string => Boolean(id));
    const item: ActivityItem = {
      id: `${e.at}|${index}`,
      at: e.at,
      sentence,
      where: { label: context.where(e.scope) ?? e.scope },
    };
    const more = details(e);
    return {
      ...item,
      ...(more ? { details: more } : {}),
      ...(ids.length ? { ids } : {}),
    };
  });
}
