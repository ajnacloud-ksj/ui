import { type FormEvent, useId, useState } from "react";

import { Banner } from "@/components/banner";
import { Button } from "@/components/button";
import { Field, FieldLabel } from "@/components/field";
import { Input } from "@/components/input";
import { PasswordInput } from "@/components/password-input";

import {
  passwordRuleProblems,
  passwordRuleText,
} from "../shared/password-rule";
import type { PasswordPolicy } from "../signin/http";
import { type AccountApi, accountErrorMessage } from "./account-api";
import { NAME_MAX, type Profile } from "./account-contract";

/** Runs one change, and gives back the sentence for its failure (or null). */
async function attempt(run: () => Promise<void>): Promise<string | null> {
  try {
    await run();
    return null;
  } catch (error) {
    return accountErrorMessage(error);
  }
}

function value(form: HTMLFormElement, name: string): string {
  return String(new FormData(form).get(name) ?? "");
}

function Outcome({
  error,
  done,
  id,
}: {
  error: string | null;
  done: string | null;
  id: string;
}) {
  if (error)
    return (
      <Banner
        variant="destructive"
        size="sm"
        data-testid={`${id}-error`}
        title={error}
      />
    );
  if (done)
    return (
      <Banner
        variant="success"
        size="sm"
        data-testid={`${id}-done`}
        title={done}
      />
    );
  return null;
}

interface SectionProps {
  api: AccountApi;
  profile: Profile;
  onChanged: () => void;
}

/** The name (the email is shown, never changed here). */
export function ProfileSection({ api, profile, onChanged }: SectionProps) {
  const id = useId();
  const [name, setName] = useState(profile.name);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  async function save(event: FormEvent) {
    event.preventDefault();
    const failure = await attempt(() => api.updateName(name.trim()));
    setError(failure);
    setDone(failure ? null : "Your name is saved.");
    if (!failure) onChanged();
  }
  return (
    <section
      aria-labelledby={`${id}-profile`}
      className="flex flex-col gap-4 rounded-ajna-lg border border-ajna-border bg-ajna-card p-5"
    >
      <h2 id={`${id}-profile`} className="m-0 text-base font-semibold">
        Profile
      </h2>
      <form className="flex flex-col gap-1.5" onSubmit={(e) => void save(e)}>
        <FieldLabel htmlFor={`${id}-name`} className="font-semibold">
          Name
        </FieldLabel>
        <div className="flex flex-wrap gap-2">
          <Input
            id={`${id}-name`}
            className="min-w-0 flex-[1_1_12rem]"
            value={name}
            onChange={(e) => setName(e.target.value)}
            data-testid="account-name"
          />
          <Button
            type="submit"
            disabled={
              name.trim() === "" ||
              name.trim().length > NAME_MAX ||
              name.trim() === profile.name
            }
            data-testid="account-name-save"
          >
            Save the name
          </Button>
        </div>
      </form>
      <div className="flex flex-col gap-1 border-t border-ajna-border pt-4">
        <span className="text-sm font-semibold">Email</span>
        <span className="text-sm" data-testid="account-email">
          {profile.email}
        </span>
        <span className="text-sm text-ajna-muted-foreground">
          You sign in with this email.
        </span>
      </div>
      <Outcome error={error} done={done} id="account-name" />
    </section>
  );
}

/** The current and the new password, under the platform rule. */
export function PasswordSection({
  api,
  policy,
}: {
  api: AccountApi;
  policy: PasswordPolicy | null;
}) {
  const id = useId();
  const [proposed, setProposed] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const misses = proposed ? passwordRuleProblems(policy, proposed) : [];
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const current = value(form, "current");
    const next = value(form, "proposed");
    const repeat = value(form, "repeat");
    // The typed passwords never stay on the page after an attempt, whatever its outcome.
    form.reset();
    setProposed("");
    if (next !== repeat)
      return setError("The two new passwords are not the same.");
    const failure = await attempt(() => api.changePassword(current, next));
    setError(failure);
    setDone(failure ? null : "Your password is changed.");
  }
  return (
    <div className="space-y-3">
      <p
        className="text-sm text-ajna-muted-foreground"
        data-testid="account-password-rule"
      >
        {passwordRuleText(policy)}
      </p>
      <form className="space-y-3" onSubmit={(e) => void save(e)}>
        <Field>
          <FieldLabel htmlFor={`${id}-current`}>Current password</FieldLabel>
          <PasswordInput
            id={`${id}-current`}
            name="current"
            autoComplete="current-password"
            data-testid="account-password-current"
          />
        </Field>
        <Field>
          <FieldLabel htmlFor={`${id}-proposed`}>New password</FieldLabel>
          <PasswordInput
            id={`${id}-proposed`}
            name="proposed"
            autoComplete="new-password"
            onChange={(e) => setProposed(e.target.value)}
            data-testid="account-password-new"
          />
        </Field>
        <Field>
          <FieldLabel htmlFor={`${id}-repeat`}>New password again</FieldLabel>
          <PasswordInput
            id={`${id}-repeat`}
            name="repeat"
            autoComplete="new-password"
            data-testid="account-password-repeat"
          />
        </Field>
        {misses.length > 0 && (
          <p
            className="text-sm text-ajna-destructive-text"
            data-testid="account-password-misses"
          >
            The new password needs {misses.join(", ")}.
          </p>
        )}
        <Button
          type="submit"
          disabled={!proposed || misses.length > 0}
          data-testid="account-password-save"
        >
          Change the password
        </Button>
      </form>
      <Outcome error={error} done={done} id="account-password" />
    </div>
  );
}
