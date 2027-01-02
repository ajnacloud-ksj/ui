import { useId, useState } from "react";

import { Banner } from "@/components/banner";
import { Button } from "@/components/button";
import { Field, FieldLabel } from "@/components/field";
import { Input } from "@/components/input";

import type { CapabilityMenu, StarterRole } from "./role-contract";
import {
  type DraftContext,
  draftProblems,
  needsMember,
  type RoleDraft,
} from "./role-rules";
import {
  BASE_ROLES,
  type BaseRole,
  type Me,
  type RoleDefinition,
} from "./scope-contract";
import { nativeSelect } from "./scope-invite-dialog";
import { can, roleRank } from "./scope-rules";

const word = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** A role's name as people type it ("Quality lead") in the form the platform stores. */
const roleNameOf = (typed: string) =>
  typed.trimStart().toLowerCase().replace(/\s+/g, "-");

/** An admin or owner has every action of the app without naming one. */
const HOLDS_EVERY_ACTION: ReadonlySet<string> = new Set(["admin", "owner"]);

const BASE_HELP: Readonly<Record<string, string>> = {
  viewer: "Can open the app and see its data, and change nothing.",
  member:
    "Can also change general data. Tick which of the app's own actions it can do.",
  admin:
    "Can do everything in the app, and manages its members, roles and settings.",
  owner: "Can do everything an admin can, and manages the owners.",
};

interface RoleEditorProps {
  menu: CapabilityMenu;
  me: Me;
  actorBase: BaseRole;
  /** The role being changed, or null for a new one. */
  role: RoleDefinition | null;
  existingNames: readonly string[];
  /** The button waits for it, so one click sends one save. */
  onSave: (draft: RoleDraft) => void | Promise<void>;
  onCancel: () => void;
}

/**
 * Compose one role: a name (new roles only), one base role up to the composer's own, and
 * capabilities from the app's generated menu, by their labels. A capability the composer
 * does not hold is shown but cannot be given. Every problem is listed by name before saving.
 */
export function RoleEditor({
  menu,
  me,
  actorBase,
  role,
  existingNames,
  onSave,
  onCancel,
}: RoleEditorProps) {
  const id = useId();
  const [name, setName] = useState(role?.name ?? "");
  // The least base that can hold the app's actions is preselected for a new role.
  const [base, setBase] = useState<string>(
    role?.base ??
      (menu.capabilities.some((c) => needsMember("viewer", c))
        ? "member"
        : BASE_ROLES[0]),
  );
  const [saving, setSaving] = useState(false);
  const [caps, setCaps] = useState<readonly string[]>(role?.capabilities ?? []);
  const ctx: DraftContext = {
    menu,
    me,
    actorBase,
    existingNames,
    isNew: role === null,
  };
  // A space typed last is a hyphen only once more of the name follows.
  const draft = { name: name.replace(/-+$/, ""), base, capabilities: caps };
  const problems = draftProblems(draft, ctx);
  const bases = BASE_ROLES.filter(
    (b) => roleRank(b) <= roleRank(actorBase),
  ) as readonly string[];
  const everything = HOLDS_EVERY_ACTION.has(base);
  const toggle = (cap: string, on: boolean) =>
    setCaps((now) => (on ? [...now, cap] : now.filter((c) => c !== cap)));
  const startFrom = (starter: StarterRole) => {
    setBase(starter.base);
    setCaps(starter.capabilities);
  };

  return (
    <section
      className="space-y-4 rounded-md border border-ajna-border p-4"
      aria-label="Role editor"
      data-testid="role-editor"
    >
      <h3 className="text-sm font-semibold">
        {role ? `Change the role ${word(role.name)}` : "A new role"}
      </h3>
      {!role && (
        <Field>
          <FieldLabel htmlFor={`${id}-name`}>Name</FieldLabel>
          <Input
            id={`${id}-name`}
            value={name}
            autoComplete="off"
            placeholder="For example: estimator"
            onChange={(e) => setName(roleNameOf(e.target.value))}
            data-testid="role-editor-name"
          />
        </Field>
      )}
      {!role && menu.starter_roles.length > 0 && (
        <Field>
          <FieldLabel htmlFor={`${id}-starter`}>Start from</FieldLabel>
          <select
            id={`${id}-starter`}
            className={nativeSelect}
            value=""
            data-testid="role-editor-starter"
            onChange={(e) => {
              const starter = menu.starter_roles.find(
                (s) => s.name === e.target.value,
              );
              if (starter) startFrom(starter);
            }}
          >
            <option value="">Choose a starter role</option>
            {menu.starter_roles.map((s) => (
              <option key={s.name} value={s.name}>
                {word(s.name)}
              </option>
            ))}
          </select>
        </Field>
      )}
      <Field>
        <FieldLabel htmlFor={`${id}-base`}>Starts as</FieldLabel>
        <select
          id={`${id}-base`}
          className={nativeSelect}
          value={base}
          onChange={(e) => setBase(e.target.value)}
          data-testid="role-editor-base"
        >
          {(bases.includes(base) ? bases : [...bases, base]).map((b) => (
            <option key={b} value={b}>
              {word(b)}
            </option>
          ))}
        </select>
        {BASE_HELP[base] && (
          <p className="m-0 text-sm text-ajna-muted-foreground">
            {BASE_HELP[base]}
          </p>
        )}
      </Field>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">What this role can do</legend>
        {caps
          .filter((cap) => !menu.capabilities.some((m) => m.name === cap))
          .map((cap) => (
            <label
              key={cap}
              className="flex items-start gap-2 text-sm"
              data-testid={`role-cap-${cap}`}
            >
              <input
                type="checkbox"
                checked
                onChange={() => toggle(cap, false)}
              />
              <span>
                <span className="font-medium">Unknown capability</span>{" "}
                <code className="text-xs">{cap}</code>
                <span className="block text-xs text-ajna-destructive-text">
                  Unknown: this app no longer has this capability. Clear it to
                  save the role.
                </span>
              </span>
            </label>
          ))}
        {menu.capabilities.map((c) => {
          const held = can(me, c.name);
          const blocked = !held || needsMember(base, c);
          return (
            <label
              key={c.name}
              className="flex items-start gap-2 text-sm"
              data-testid={`role-cap-${c.name}`}
            >
              <input
                type="checkbox"
                checked={everything || caps.includes(c.name)}
                disabled={everything || (blocked && !caps.includes(c.name))}
                onChange={(e) => toggle(c.name, e.target.checked)}
              />
              <span>
                <span className="font-medium">{c.label}</span>
                {!held && (
                  <span className="block text-xs text-ajna-muted-foreground">
                    You cannot give this: you do not have it yourself.
                  </span>
                )}
                {held && needsMember(base, c) && (
                  <span className="block text-xs text-ajna-muted-foreground">
                    Changes data: start the role as Member to give this.
                  </span>
                )}
              </span>
            </label>
          );
        })}
      </fieldset>
      {problems.length > 0 && (
        <Banner
          variant="destructive"
          size="sm"
          data-testid="role-editor-problems"
          title="This role cannot be saved yet"
          description={problems.map((p) => p.message).join(" ")}
        />
      )}
      <div className="flex gap-2">
        <Button
          disabled={saving || problems.length > 0}
          onClick={() => {
            setSaving(true);
            void Promise.resolve(onSave(draft)).finally(() => setSaving(false));
          }}
          data-testid="role-editor-save"
        >
          {role ? "Save a new version" : "Create the role"}
        </Button>
        <Button variant="secondary" disabled={saving} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </section>
  );
}
