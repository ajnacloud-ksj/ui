import { type FormEvent, useState } from "react";

import { Button } from "@/components/button";
import { Checkbox } from "@/components/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/dialog";

import { roleDeltas, roleEditor, roleLabel } from "./role-sets";
import {
  isSlowAnswer,
  ScopeMembersError,
  scopeMembersErrorCode,
  scopeMembersErrorMessage,
  SLOW_CHANGE_MESSAGE,
} from "./scope-api";
import type {
  BaseRole,
  MemberRoleChanges,
  Membership,
  RoleDefinition,
} from "./scope-contract";

/** The refusal that the same save passes once confirmed (the person's own record only). */
const CONFIRM_LOWER = "confirm_lower_own_access";

/**
 * "Edit roles" of one person: one box per role this page gives, the held ones ticked, and the
 * held roles it does not change, each with the reason. Save sends ONE call that names only what
 * was ticked or cleared, so no other role is ever taken away.
 */
export function EditRolesDialog({
  member,
  actorBase,
  roles,
  onSave,
  onClose,
}: {
  member: Membership;
  actorBase: BaseRole;
  roles: readonly RoleDefinition[];
  /** Resolves when the change is saved; rejects with the refusal. */
  onSave: (input: MemberRoleChanges) => Promise<void>;
  onClose: () => void;
}) {
  const [editor] = useState(() => roleEditor(member, actorBase, roles));
  const [chosen, setChosen] = useState(editor.start);
  const [saving, setSaving] = useState(false);
  const [refusal, setRefusal] = useState<unknown>(null);
  const changes = roleDeltas(editor, chosen);
  const none = chosen.size + editor.keptDirect === 0;
  const confirming =
    refusal instanceof ScopeMembersError && refusal.code === CONFIRM_LOWER;

  const toggle = (name: string, on: boolean) => {
    const next = new Set(chosen);
    if (on) next.add(name);
    else next.delete(name);
    setChosen(next);
    setRefusal(null);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (saving || none || changes.length === 0) return;
    setSaving(true);
    try {
      await onSave({ changes, ...(confirming ? { confirm_lower: true } : {}) });
      onClose();
    } catch (error) {
      console.error(
        `Members: a role change failed (${scopeMembersErrorCode(error)})`,
      );
      setRefusal(error);
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent data-testid="edit-roles">
        <DialogHeader>
          <DialogTitle>{`Roles of ${member.name || member.email}`}</DialogTitle>
          <DialogDescription>
            Tick every role this person needs. They can do everything their
            roles allow together. The change is recorded in the audit trail.
          </DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={(e) => void submit(e)} noValidate>
          <fieldset className="m-0 space-y-2 border-0 p-0">
            <legend className="mb-2 text-sm font-semibold">Roles</legend>
            {editor.options.map((r) => (
              <label key={r.name} className="flex items-center gap-2 text-sm">
                <Checkbox
                  checked={chosen.has(r.name)}
                  disabled={saving}
                  onCheckedChange={(on) => toggle(r.name, on === true)}
                  data-testid={`edit-roles-${r.name}`}
                />
                {roleLabel(roles, r.name)}
              </label>
            ))}
          </fieldset>
          {editor.kept.length > 0 && (
            <div className="text-sm">
              <p className="m-0 font-semibold">Not changed here</p>
              <ul className="m-0 list-none p-0" data-testid="edit-roles-kept">
                {editor.kept.map((k) => (
                  <li key={`${k.role}|${k.why}`}>
                    {roleLabel(roles, k.role)}
                    <span className="text-ajna-muted-foreground">
                      {` (${k.why})`}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div aria-live="polite" className="text-sm">
            {none && (
              <p className="m-0 text-ajna-destructive-text">
                Keep at least one role. To end all access here, remove the
                person.
              </p>
            )}
            {refusal !== null && (
              <p
                className="m-0 text-ajna-destructive-text"
                data-testid="edit-roles-refusal"
                data-error-code={scopeMembersErrorCode(refusal)}
              >
                {isSlowAnswer(refusal)
                  ? SLOW_CHANGE_MESSAGE
                  : scopeMembersErrorMessage(refusal)}
              </p>
            )}
          </div>
          <DialogFooter>
            <Button variant="secondary" disabled={saving} onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={saving || none || changes.length === 0}
              data-testid="edit-roles-save"
            >
              {confirming ? "Lower my access" : "Save roles"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
