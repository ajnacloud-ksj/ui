import { useId, useState } from "react";

import { Banner } from "@/components/banner";
import { Button } from "@/components/button";
import { Field, FieldLabel } from "@/components/field";
import { Input } from "@/components/input";

import type { CapabilityMenu, StarterRole } from "./role-contract";
import { type DraftContext, draftProblems, type RoleDraft } from "./role-rules";
import {
  BASE_ROLES,
  type BaseRole,
  type Me,
  type RoleDefinition,
} from "./scope-contract";
import { nativeSelect } from "./scope-invite-dialog";
import { can, roleRank } from "./scope-rules";

interface RoleEditorProps {
  menu: CapabilityMenu;
  me: Me;
  actorBase: BaseRole;
  /** The role being changed, or null for a new one. */
  role: RoleDefinition | null;
  existingNames: readonly string[];
  /** False once the step-up window is over: saving is disabled. */
  fresh: boolean;
  onSave: (draft: RoleDraft) => void;
  onCancel: () => void;
}

/**
 * Compose one role: a name (new roles only), one base role up to the composer's own, and
 * capabilities from the app's generated menu with their labels. A capability the composer
 * does not hold is shown but cannot be given. Every problem is listed by name before saving.
 */
export function RoleEditor({
  menu,
  me,
  actorBase,
  role,
  existingNames,
  fresh,
  onSave,
  onCancel,
}: RoleEditorProps) {
  const id = useId();
  const [name, setName] = useState(role?.name ?? "");
  // The least base role is preselected for a new role.
  const [base, setBase] = useState<string>(role?.base ?? BASE_ROLES[0]);
  const [caps, setCaps] = useState<readonly string[]>(role?.capabilities ?? []);
  const ctx: DraftContext = {
    menu,
    me,
    actorBase,
    existingNames,
    isNew: role === null,
  };
  const draft = { name, base, capabilities: caps };
  const problems = draftProblems(draft, ctx);
  const bases = BASE_ROLES.filter(
    (b) => roleRank(b) <= roleRank(actorBase),
  ) as readonly string[];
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
        {role ? `Change the role ${role.name}` : "A new role"}
      </h3>
      {!role && (
        <Field>
          <FieldLabel htmlFor={`${id}-name`}>Name</FieldLabel>
          <Input
            id={`${id}-name`}
            value={name}
            autoComplete="off"
            onChange={(e) => setName(e.target.value.trim())}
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
                {s.name}
              </option>
            ))}
          </select>
        </Field>
      )}
      <Field>
        <FieldLabel htmlFor={`${id}-base`}>Base role</FieldLabel>
        <select
          id={`${id}-base`}
          className={nativeSelect}
          value={base}
          onChange={(e) => setBase(e.target.value)}
          data-testid="role-editor-base"
        >
          {(bases.includes(base) ? bases : [...bases, base]).map((b) => (
            <option key={b} value={b}>
              {b}
            </option>
          ))}
        </select>
      </Field>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">
          Capabilities of this app
        </legend>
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
          return (
            <label
              key={c.name}
              className="flex items-start gap-2 text-sm"
              data-testid={`role-cap-${c.name}`}
            >
              <input
                type="checkbox"
                checked={caps.includes(c.name)}
                disabled={!held && !caps.includes(c.name)}
                onChange={(e) => toggle(c.name, e.target.checked)}
              />
              <span>
                <span className="font-medium">{c.label}</span>{" "}
                <code className="text-xs">{c.name}</code>
                <span className="block text-xs text-ajna-muted-foreground">
                  {c.tables.length > 0 && `Writes: ${c.tables.join(", ")}. `}
                  {c.reads.length > 0 && `Reads: ${c.reads.join(", ")}. `}
                  {!held && "You do not hold this capability."}
                </span>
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
          disabled={!fresh || problems.length > 0}
          onClick={() => onSave(draft)}
          data-testid="role-editor-save"
        >
          {role ? "Save a new version" : "Create the role"}
        </Button>
        <Button variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </section>
  );
}
