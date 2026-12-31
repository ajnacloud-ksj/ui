import type { ReactNode } from "react";

import {
  ActivityIcon,
  type ActivityItem,
  type ActivityTone,
} from "@/components/activity-log";

import type { AuditEntry, Membership, ScopeId } from "./scope-contract";

export interface MembershipActivityContext {
  /** The members the screen holds: a person is named by the name on their record (from the
   *  directory), else the email. A screen that does not read the members (Org settings) leaves
   *  it out: then a person is "A member", with the id in the details. No extra read is made. */
  members?: readonly Membership[];
  /** The name of a scope for people, for example "Organisation" or an app's name. */
  where: (scope: ScopeId) => string | undefined;
}

const GONE = "a person who is not a member now";

function word(value: unknown): string {
  const text = String(value ?? "");
  return text ? text[0].toUpperCase() + text.slice(1) : "";
}

/** The org settings in words: in a sentence, and as the label in the details. A key outside
 *  this list keeps its raw name in the details, and the sentence says "the settings". */
const SETTING_WORDS: Record<
  string,
  { sentence: string; label: string; value?: (v: unknown) => string }
> = {
  display_name: {
    sentence: "the name of the organisation",
    label: "Name of the organisation",
  },
  primary_color: { sentence: "the primary colour", label: "Primary colour" },
  logo_url: { sentence: "the logo", label: "Logo" },
  require_authenticator: {
    sentence: "the sign-in rule",
    label: "Every member must use an authenticator",
    value: (v) => (v === true ? "On" : v === false ? "Off" : shown(v)),
  },
};

function settingKeys(e: AuditEntry): string[] {
  return (e.target ?? "").split(",").filter(Boolean);
}

/** "the primary colour", "the name of the organisation and the logo", or "the settings" when
 *  any key is outside the known ones. */
function settingsPhrase(keys: readonly string[]): string {
  const words = keys.map((k) => SETTING_WORDS[k]?.sentence);
  if (words.length === 0 || words.some((w) => w === undefined))
    return "the settings";
  if (words.length === 1) return words[0] as string;
  return `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

function shown(value: unknown): string {
  if (value === null || value === undefined) return "nothing";
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

/** A person in a sentence: a real name or email is bold; a generic phrase is not. */
interface Person {
  label: string;
  known: boolean;
}

function Name({ person, start }: { person: Person; start?: boolean }) {
  if (person.known)
    return <strong className="font-semibold">{person.label}</strong>;
  return <>{start ? word(person.label) : person.label}</>;
}

interface Parts {
  who: Person;
  whom: Person;
  place: string;
  e: AuditEntry;
}

/** The roles of an audit entry's `added` or `removed` list, in words ("" for none). */
function roleNames(value: unknown): string {
  if (!Array.isArray(value)) return "";
  return value
    .map((held) => (held as { role?: unknown } | null)?.role)
    .filter((role): role is string => typeof role === "string")
    .map(word)
    .join(", ");
}

type Say = (p: Parts) => ReactNode;

const Who = ({ who }: { who: Person }) => <Name person={who} start />;

/** The audit actions the cockpit writes (memberships/service.py, settings.py), in words. */
const SENTENCES: Readonly<Record<string, Say>> = {
  "member.invite": ({ who, whom, e }) => (
    <>
      <Who who={who} /> invited <Name person={whom} />
      {e.after?.role_name ? ` as ${word(e.after.role_name)}` : ""}.
    </>
  ),
  "member.invite_resend": ({ who, whom }) => (
    <>
      <Who who={who} /> sent the invitation to <Name person={whom} /> again.
    </>
  ),
  "member.invite_expired": ({ whom }) => (
    <>
      The invitation to <Name person={whom} /> ended.
    </>
  ),
  "member.accept": ({ who }) => (
    <>
      <Who who={who} /> accepted the invitation.
    </>
  ),
  "member.role": ({ who, whom, e }) => (
    <>
      <Who who={who} /> changed the role of <Name person={whom} /> from{" "}
      {word(e.before?.role_name)} to {word(e.after?.role_name)}.
    </>
  ),
  "member.role.assign": ({ who, whom, e }) => {
    const added = roleNames(e.after?.added);
    const removed = roleNames(e.after?.removed);
    const parts = [
      added && `added ${added}`,
      removed && `removed ${removed}`,
    ].filter(Boolean);
    return (
      <>
        <Who who={who} /> changed the roles of <Name person={whom} />
        {parts.length ? `: ${parts.join("; ")}` : ""}.
      </>
    );
  },
  "member.suspend": ({ who, whom, place }) => (
    <>
      <Who who={who} /> suspended <Name person={whom} />.{" "}
      <Name person={whom} start /> cannot sign in to {place} until resumed.
    </>
  ),
  "member.resume": ({ who, whom }) => (
    <>
      <Who who={who} /> resumed <Name person={whom} />.
    </>
  ),
  "member.remove": ({ who, whom }) => (
    <>
      <Who who={who} /> removed <Name person={whom} />.
    </>
  ),
  "role.define": ({ who, e }) => {
    const base = e.after?.base ? `, based on ${word(e.after.base)}` : "";
    const caps = Array.isArray(e.after?.capabilities)
      ? `, with ${e.after.capabilities.length} permission${e.after.capabilities.length === 1 ? "" : "s"}`
      : "";
    return (
      <>
        <Who who={who} /> {e.before ? "changed" : "created"} the role{" "}
        <strong className="font-semibold">{word(e.target)}</strong>
        {base}
        {caps}.
      </>
    );
  },
  "settings.write": ({ who, e }) => (
    <>
      <Who who={who} /> changed {settingsPhrase(settingKeys(e))}.
    </>
  ),
  "settings.logo": ({ who }) => (
    <>
      <Who who={who} /> changed the logo.
    </>
  ),
};

/** The kind's picture and colour (decoration: the sentence says it in words). */
const KIND: Readonly<Record<string, { icon: ReactNode; tone: ActivityTone }>> =
  {
    "member.invite": { icon: <ActivityIcon kind="invite" />, tone: "accent" },
    "member.invite_resend": {
      icon: <ActivityIcon kind="send" />,
      tone: "info",
    },
    "member.invite_expired": {
      icon: <ActivityIcon kind="expired" />,
      tone: "neutral",
    },
    "member.accept": { icon: <ActivityIcon kind="accept" />, tone: "success" },
    "member.role": {
      icon: <ActivityIcon kind="role-change" />,
      tone: "accent",
    },
    "member.role.assign": {
      icon: <ActivityIcon kind="role-change" />,
      tone: "accent",
    },
    "member.suspend": { icon: <ActivityIcon kind="pause" />, tone: "warning" },
    "member.resume": { icon: <ActivityIcon kind="resume" />, tone: "success" },
    "member.remove": { icon: <ActivityIcon kind="remove" />, tone: "danger" },
    "role.define": { icon: <ActivityIcon kind="role" />, tone: "neutral" },
    "settings.write": {
      icon: <ActivityIcon kind="settings" />,
      tone: "neutral",
    },
    "settings.logo": { icon: <ActivityIcon kind="image" />, tone: "neutral" },
  };

/** Actions whose target is a person (a sub), not a role or setting name. */
const PERSON_TARGET = (action: string) => action.startsWith("member.");

function RoleChange({ from, to }: { from: unknown; to: unknown }) {
  return (
    <>
      <del className="rounded-ajna-sm bg-ajna-destructive-tint px-1 text-ajna-destructive-text">
        {word(from)}
      </del>{" "}
      to{" "}
      <ins className="rounded-ajna-sm bg-ajna-success-tint px-1 text-ajna-success no-underline">
        {word(to)}
      </ins>
    </>
  );
}

/** The cockpit notes "via: org" on a change an org owner or admin made in an app. */
function through(e: AuditEntry): ActivityItem["details"] {
  return (e.after?.via ?? e.before?.via) === "org"
    ? [{ label: "Done through", value: "An organisation role" }]
    : [];
}

function details(e: AuditEntry): ActivityItem["details"] {
  const more = [...(changes(e) ?? []), ...(through(e) ?? [])];
  return more.length ? more : undefined;
}

function changes(e: AuditEntry): ActivityItem["details"] {
  if (e.action === "member.role")
    return [
      {
        label: "Role",
        value: (
          <RoleChange from={e.before?.role_name} to={e.after?.role_name} />
        ),
      },
    ];
  if (e.action === "settings.write" && e.before && e.after)
    return settingKeys(e).map((field) => {
      const words = SETTING_WORDS[field];
      const value = words?.value ?? shown;
      return {
        label: words?.label ?? field,
        value: `${value(e.before?.[field])} to ${value(e.after?.[field])}`,
      };
    });
  return undefined;
}

/**
 * The scope's audit entries as Activity items: one sentence each, in words, with the person
 * named from their member record. An action outside the list is shown by its name.
 * No `outcome`: the cockpit's audit holds only the changes that happened.
 */
export function membershipActivity(
  entries: readonly AuditEntry[],
  context: MembershipActivityContext,
): ActivityItem[] {
  const known = context.members;
  const listed = new Map((known ?? []).map((m) => [m.sub, m]));
  // A name first (the list's, then the entry's), then an email (the list's, then the entry's),
  // so the actor and the target read the same way. Else plain words. No extra read is made.
  const person = (
    sub: string | undefined,
    email?: string,
    name?: string,
  ): Person => {
    const m = sub ? listed.get(sub) : undefined;
    const label = m?.name || name || m?.email || email;
    if (label) return { label, known: true };
    return { label: known ? GONE : "a member", known: false };
  };
  return entries.map((e, index) => {
    const who: Person = e.actor
      ? person(e.actor, e.actor_email, e.actor_name)
      : { label: "The platform", known: false };
    const whom: Person =
      e.target && PERSON_TARGET(e.action)
        ? person(e.target, e.target_email, e.target_name)
        : { label: "", known: false };
    const place = context.where(e.scope) ?? e.scope;
    const say = SENTENCES[e.action];
    const sentence = say ? (
      say({ who, whom, place, e })
    ) : (
      <>
        <Who who={who} />: {e.action}
        {whom.label ? (
          <>
            , for <Name person={whom} />
          </>
        ) : null}
        .
      </>
    );
    const ids = [
      e.actor,
      PERSON_TARGET(e.action) ? e.target : undefined,
    ].filter((id): id is string => Boolean(id));
    const kind = KIND[e.action] ?? { icon: null, tone: "neutral" as const };
    const item: ActivityItem = {
      id: `${e.at}|${index}`,
      at: e.at,
      sentence,
      where: { label: place },
      icon: kind.icon,
      tone: kind.tone,
    };
    const more = details(e);
    return {
      ...item,
      ...(more ? { details: more } : {}),
      ...(ids.length ? { ids } : {}),
    };
  });
}
