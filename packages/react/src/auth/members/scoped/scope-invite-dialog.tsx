import { type FormEvent, useId, useState } from "react";

import { Button } from "@/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/dialog";
import { Field, FieldError, FieldLabel } from "@/components/field";
import { Input } from "@/components/input";

import { invitableRoles, roleLabel, severalRoles } from "./role-sets";
import {
  type BaseRole,
  INVITE_DAYS,
  type InviteInput,
  type RoleDefinition,
} from "./scope-contract";
import { leastRole } from "./scope-rules";

export const nativeSelect =
  "h-9 w-full rounded-md border border-ajna-border bg-ajna-background px-3 text-sm text-ajna-foreground disabled:opacity-50";

const DAYS = Array.from(
  { length: INVITE_DAYS.max - INVITE_DAYS.min + 1 },
  (_, i) => INVITE_DAYS.min + i,
);

interface ScopeInviteDialogProps {
  open: boolean;
  actorBase: BaseRole;
  roles: readonly RoleDefinition[];
  /** An app's invitation may name its owner role; an organisation's owner has its own flow. */
  inApp: boolean;
  onOpenChange: (open: boolean) => void;
  /** Called with a complete, valid invite; the screen confirms it before sending. */
  onSubmit: (input: InviteInput) => void;
}

/**
 * The invite form: only roles up to the actor's own, the least one preselected, and an expiry
 * of 7 days preselected. The request always carries the chosen expiry.
 */
export function ScopeInviteDialog({
  open,
  actorBase,
  roles,
  inApp,
  onOpenChange,
  onSubmit,
}: ScopeInviteDialogProps) {
  const id = useId();
  const offered = invitableRoles(actorBase, roles, inApp);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState(leastRole(offered)?.name ?? "");
  const [days, setDays] = useState(String(INVITE_DAYS.default));
  const [error, setError] = useState("");
  const valid = email.includes("@") && role !== "";

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!valid) return setError("Enter an email and a role.");
    setError("");
    onSubmit({
      email: email.trim(),
      role_name: role,
      expires_in_days: Number(days),
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Invite a person</DialogTitle>
          <DialogDescription>
            The person gets an email to join. The invitation ends after the days
            you choose (7 days unless you change it).
          </DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={submit} noValidate>
          <Field>
            <FieldLabel htmlFor={`${id}-email`}>Email</FieldLabel>
            <Input
              id={`${id}-email`}
              type="email"
              autoComplete="off"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              data-testid="scope-invite-email"
            />
          </Field>
          <Field>
            <FieldLabel htmlFor={`${id}-role`}>Role</FieldLabel>
            <select
              id={`${id}-role`}
              className={nativeSelect}
              value={role}
              onChange={(e) => setRole(e.target.value)}
              data-testid="scope-invite-role"
            >
              {offered.map((r) => (
                <option key={r.name} value={r.name}>
                  {severalRoles(roles) ? roleLabel(roles, r.name) : r.name}
                </option>
              ))}
            </select>
          </Field>
          <Field>
            <FieldLabel htmlFor={`${id}-days`}>
              Invitation ends after
            </FieldLabel>
            <select
              id={`${id}-days`}
              className={nativeSelect}
              value={days}
              onChange={(e) => setDays(e.target.value)}
              data-testid="scope-invite-days"
            >
              {DAYS.map((d) => (
                <option key={d} value={String(d)}>
                  {d === 1 ? "1 day" : `${d} days`}
                </option>
              ))}
            </select>
          </Field>
          {error && <FieldError>{error}</FieldError>}
          <DialogFooter>
            <Button variant="secondary" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={!valid}
              data-testid="scope-invite-submit"
            >
              Invite
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
