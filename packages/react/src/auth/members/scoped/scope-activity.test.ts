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
const sentence = (e: Partial<AuditEntry>) =>
  membershipActivity([entry(e)], { members, where })[0];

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
      "ravi@acme.example suspended meera@acme.example.",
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

  it("settings changes list each field from and to", () => {
    const item = sentence({
      action: "settings.write",
      scope: ORG,
      target: "timezone,currency",
      before: { timezone: "UTC", currency: "INR" },
      after: { timezone: "Asia/Kolkata", currency: "INR" },
    });
    expect(item.sentence).toBe(
      "ravi@acme.example changed the settings timezone, currency.",
    );
    expect(item.details).toEqual([
      { label: "timezone", value: "UTC to Asia/Kolkata" },
      { label: "currency", value: "INR to INR" },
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
    expect(item.sentence).toBe("A member changed the logo.");
    expect(item.ids).toEqual(["s-ravi"]);
  });

  it("no outcome: the audit holds only the changes that happened", () => {
    expect(sentence({}).outcome).toBeUndefined();
  });
});
