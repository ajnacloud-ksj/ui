import { isValidElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { membershipActivity } from "./scope-activity";
import type { AuditEntry, Membership } from "./scope-contract";

const ORG = "org:acme";
const PM = "app:acme:plantmanager";
const member = (sub: string, email: string): Membership => ({
  scope: ORG,
  sub,
  email,
  role_name: "member",
  status: "active",
  granted_by: "s-asha",
  granted_at: "2026-12-01T00:00:00Z",
});
const members = [
  member("s-asha", "asha@acme.example"),
  member("s-ravi", "ravi@acme.example"),
  member("s-meera", "meera@acme.example"),
];
const labels: Record<string, string> = {
  [ORG]: "Organisation",
  [PM]: "Plant Manager",
};
const where = (scope: string) => labels[scope];
const entry = (e: Partial<AuditEntry>): AuditEntry => ({
  at: "2026-12-10T10:50:00Z",
  actor: "s-ravi",
  action: "member.role",
  scope: PM,
  target: "s-meera",
  ...e,
});
/** The words a person reads: the rendered node without its tags. */
const text = (node: ReactNode) =>
  renderToStaticMarkup(<>{node}</>)
    .replace(/<[^>]+>/g, "")
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, "&");
const sentence = (e: Partial<AuditEntry>) => {
  const item = membershipActivity([entry(e)], { members, where })[0];
  return {
    ...item,
    sentence: text(item.sentence),
    details: item.details?.map((d) => ({ ...d, value: text(d.value) })),
    icon: isValidElement(item.icon),
  };
};

describe("membershipActivity: each change as one sentence in words", () => {
  it("a role change says from and to, and where", () => {
    const item = sentence({
      before: { role_name: "viewer" },
      after: { role_name: "member" },
    });
    expect(item.sentence).toBe(
      "ravi@acme.example changed the role of meera@acme.example from Viewer to Member.",
    );
    expect(item.where).toEqual({ label: "Plant Manager" });
    expect(item.tone).toBe("accent");
    expect(item.icon).toBe(true);
    expect(item.details).toEqual([
      { label: "Role", value: "Viewer to Member" },
    ]);
    expect(item.ids).toEqual(["s-ravi", "s-meera"]);
  });

  it.each<[Partial<AuditEntry>, string]>([
    [
      {
        action: "member.invite",
        target: "s-sam",
        after: { role_name: "member" },
      },
      "ravi@acme.example invited a person who is not a member now as Member.",
    ],
    [
      { action: "member.accept", actor: "s-meera", target: "s-meera" },
      "meera@acme.example accepted the invitation.",
    ],
    [
      { action: "member.suspend" },
      "ravi@acme.example suspended meera@acme.example. meera@acme.example cannot sign in to Plant Manager until resumed.",
    ],
    [
      { action: "member.resume" },
      "ravi@acme.example resumed meera@acme.example.",
    ],
    [
      { action: "member.remove" },
      "ravi@acme.example removed meera@acme.example.",
    ],
    [
      { action: "member.invite_resend" },
      "ravi@acme.example sent the invitation to meera@acme.example again.",
    ],
    [
      { action: "member.invite_expired", actor: "" },
      "The invitation to meera@acme.example ended.",
    ],
    [
      { action: "role.define", target: "Approver", before: undefined },
      "ravi@acme.example created the role Approver.",
    ],
    [
      { action: "role.define", target: "Approver", before: { base: "member" } },
      "ravi@acme.example changed the role Approver.",
    ],
    [
      { action: "settings.logo", target: "" },
      "ravi@acme.example changed the logo.",
    ],
  ])("%o", (e, text) => {
    expect(sentence(e).sentence).toBe(text);
  });

  it('an invite without a role in the record says no role (never "as .")', () => {
    expect(
      sentence({ action: "member.invite", after: undefined }).sentence,
    ).toBe("ravi@acme.example invited meera@acme.example.");
  });

  it("an action outside the list is shown by its name, never dropped", () => {
    expect(sentence({ action: "member.support_notice" }).sentence).toBe(
      "ravi@acme.example: member.support_notice, for meera@acme.example.",
    );
  });

  it("a setting outside the known ones: the sentence says the settings, the details keep the raw key", () => {
    const item = sentence({
      action: "settings.write",
      scope: ORG,
      target: "timezone,currency",
      before: { timezone: "UTC", currency: "INR" },
      after: { timezone: "Asia/Kolkata", currency: "INR" },
    });
    expect(item.sentence).toBe("ravi@acme.example changed the settings.");
    expect(item.details).toEqual([
      { label: "timezone", value: "UTC to Asia/Kolkata" },
      { label: "currency", value: "INR to INR" },
    ]);
  });

  it("one known setting is named in words, in the sentence and in the details", () => {
    const item = sentence({
      action: "settings.write",
      scope: ORG,
      target: "primary_color",
      before: { primary_color: "#2463eb" },
      after: { primary_color: "#122450" },
    });
    expect(item.sentence).toBe("ravi@acme.example changed the primary colour.");
    expect(item.details).toEqual([
      { label: "Primary colour", value: "#2463eb to #122450" },
    ]);
  });

  it("the authenticator rule is the sign-in rule, Off to On", () => {
    const item = sentence({
      action: "settings.write",
      scope: ORG,
      target: "require_authenticator",
      before: { require_authenticator: false },
      after: { require_authenticator: true },
    });
    expect(item.sentence).toBe("ravi@acme.example changed the sign-in rule.");
    expect(item.details).toEqual([
      { label: "Every member must use an authenticator", value: "Off to On" },
    ]);
  });

  it("two known settings are joined in words", () => {
    const item = sentence({
      action: "settings.write",
      scope: ORG,
      target: "display_name,logo_url",
      before: { display_name: "Acme", logo_url: null },
      after: { display_name: "Acme Nurseries", logo_url: null },
    });
    expect(item.sentence).toBe(
      "ravi@acme.example changed the name of the organisation and the logo.",
    );
    expect(item.details?.map((d) => d.label)).toEqual([
      "Name of the organisation",
      "Logo",
    ]);
  });

  it("gives every entry its own id, also for two at the same time", () => {
    const items = membershipActivity([entry({}), entry({})], {
      members,
      where,
    });
    expect(new Set(items.map((i) => i.id)).size).toBe(2);
  });

  it("a screen without the members list names no one wrongly: the person is a member, with the id", () => {
    const [item] = membershipActivity(
      [entry({ action: "settings.logo", scope: ORG, target: "" })],
      { where },
    );
    expect(text(item.sentence)).toBe("A member changed the logo.");
    expect(item.ids).toEqual(["s-ravi"]);
  });

  it("no outcome: the audit holds only the changes that happened", () => {
    expect(sentence({}).outcome).toBeUndefined();
  });

  it("names a person in bold: the directory name where the record has one, else the email", () => {
    const named = [
      { ...member("s-ravi", "ravi@acme.example"), name: "Ravi Kumar" },
      member("s-meera", "meera@acme.example"),
    ];
    const [item] = membershipActivity(
      [
        entry({
          before: { role_name: "viewer" },
          after: { role_name: "member" },
        }),
      ],
      { members: named, where },
    );
    const html = renderToStaticMarkup(<>{item.sentence}</>);
    expect(html).toContain("<strong");
    expect(html).toMatch(/<strong[^>]*>Ravi Kumar<\/strong>/);
    expect(html).toMatch(/<strong[^>]*>meera@acme.example<\/strong>/);
  });

  it("shows a role change in the details as the old role struck through and the new one", () => {
    const [item] = membershipActivity(
      [
        entry({
          before: { role_name: "viewer" },
          after: { role_name: "member" },
        }),
      ],
      { members, where },
    );
    const html = renderToStaticMarkup(<>{item.details?.[0].value}</>);
    expect(html).toMatch(/<del[^>]*>Viewer<\/del>/);
    expect(html).toMatch(/<ins[^>]*>Member<\/ins>/);
  });

  it("says what a suspension means: the person cannot sign in there until resumed", () => {
    expect(sentence({ action: "member.suspend" }).sentence).toBe(
      "ravi@acme.example suspended meera@acme.example. meera@acme.example cannot sign in to Plant Manager until resumed.",
    );
  });

  it("says a role's base and how many permissions it has", () => {
    expect(
      sentence({
        action: "role.define",
        target: "approver",
        after: { base: "member", capabilities: ["a", "b", "c"], version: 1 },
      }).sentence,
    ).toBe(
      "ravi@acme.example created the role Approver, based on Member, with 3 permissions.",
    );
  });

  it.each<[string, string]>([
    ["member.invite", "accent"],
    ["member.accept", "success"],
    ["member.suspend", "warning"],
    ["member.resume", "success"],
    ["member.remove", "danger"],
    ["role.define", "neutral"],
  ])("gives %s an icon in the %s tone", (action, tone) => {
    const item = sentence({ action });
    expect(item.tone).toBe(tone);
    expect(item.icon).toBe(true);
  });

  it("says a change was made through an organisation role when the entry notes it", () => {
    const item = sentence({
      action: "member.suspend",
      after: { status: "suspended", via: "org" },
    });
    expect(item.details).toEqual([
      { label: "Done through", value: "An organisation role" },
    ]);
  });

  it("names a person who is not on this list by the email the entry carries", () => {
    expect(
      sentence({
        action: "member.suspend",
        actor: "s-org-admin",
        actor_email: "olga@acme.example",
      }).sentence,
    ).toBe(
      "olga@acme.example suspended meera@acme.example. meera@acme.example cannot sign in to Plant Manager until resumed.",
    );
  });
});
