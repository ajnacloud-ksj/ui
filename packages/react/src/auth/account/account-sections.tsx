import { type FormEvent, useId, useState } from "react";

import { Banner } from "@/components/banner";
import { Button } from "@/components/button";
import { Field, FieldLabel } from "@/components/field";
import { Input } from "@/components/input";
import { PasswordInput } from "@/components/password-input";

import { AuthenticatorQr, CodeField } from "../shared/authenticator-parts";
import {
  passwordRuleProblems,
  passwordRuleText,
} from "../shared/password-rule";
import type { PasswordPolicy } from "../signin/http";
import {
  type AccountApi,
  AccountError,
  accountErrorMessage,
} from "./account-api";
import type { AuthenticatorSetup, Profile } from "./account-contract";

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
    <section aria-label="Profile" className="space-y-3">
      <h3 className="text-base font-semibold">Profile</h3>
      <p className="text-sm">
        Email: <span data-testid="account-email">{profile.email}</span>
      </p>
      <form className="space-y-3" onSubmit={(e) => void save(e)}>
        <Field>
          <FieldLabel htmlFor={`${id}-name`}>Name</FieldLabel>
          <Input
            id={`${id}-name`}
            value={name}
            onChange={(e) => setName(e.target.value)}
            data-testid="account-name"
          />
        </Field>
        <Button
          type="submit"
          disabled={name.trim() === "" || name.trim() === profile.name}
          data-testid="account-name-save"
        >
          Save the name
        </Button>
      </form>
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
    <section aria-label="Password" className="space-y-3">
      <h3 className="text-base font-semibold">Password</h3>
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
    </section>
  );
}

/**
 * Add or replace the authenticator. Step-up first: the current password, and the current code
 * when one exists. There is no "remove" (an admin must keep one; the server refuses it too).
 */
export function AuthenticatorSection({
  api,
  profile,
  onChanged,
}: SectionProps) {
  const id = useId();
  const [setup, setSetup] = useState<AuthenticatorSetup | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  async function begin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const proof = {
      current_password: value(form, "current"),
      ...(profile.has_authenticator
        ? { current_code: value(form, "current_code") }
        : {}),
    };
    form.reset();
    try {
      setSetup(await api.beginAuthenticator(proof));
      setError(null);
    } catch (failure) {
      setError(accountErrorMessage(failure));
    }
  }
  /** Back to the step-up: the set-up (and its secret) leaves the page. */
  const restart = () => setSetup(null);
  async function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const code = value(event.currentTarget, "code");
    try {
      await api.verifyAuthenticator(code);
    } catch (failure) {
      setError(accountErrorMessage(failure));
      // A wrong code can be typed again; any other refusal ends this set-up.
      const retry =
        failure instanceof AccountError && failure.code === "invalid_code";
      if (!retry) restart();
      return;
    }
    setError(null);
    restart();
    setDone(
      "Your authenticator is set. We sent you an email about this change.",
    );
    onChanged();
  }
  return (
    <section aria-label="Authenticator" className="space-y-3">
      <h3 className="text-base font-semibold">Authenticator</h3>
      <p className="text-sm" data-testid="account-authenticator-state">
        {profile.has_authenticator
          ? "Your account uses an authenticator app."
          : "Your account has no authenticator app."}
      </p>
      {setup === null ? (
        <form className="space-y-3" onSubmit={(e) => void begin(e)}>
          <Field>
            <FieldLabel htmlFor={`${id}-current`}>Current password</FieldLabel>
            <PasswordInput
              id={`${id}-current`}
              name="current"
              autoComplete="current-password"
              data-testid="account-authenticator-password"
            />
          </Field>
          {profile.has_authenticator && (
            <CodeField
              id={`${id}-current-code`}
              name="current_code"
              label="The code from your current authenticator app"
              data-testid="account-authenticator-current-code"
            />
          )}
          <Button type="submit" data-testid="account-authenticator-begin">
            {profile.has_authenticator
              ? "Replace the authenticator"
              : "Add an authenticator"}
          </Button>
        </form>
      ) : (
        <form className="space-y-3" onSubmit={(e) => void verify(e)}>
          <AuthenticatorQr
            id={id}
            otpauthUri={setup.otpauth_uri}
            secret={setup.secret}
            data-testid="account-authenticator-qr"
          />
          <CodeField
            id={`${id}-code`}
            label="The 6-digit code from your authenticator app"
            data-testid="account-authenticator-code"
          />
          <div className="flex gap-2">
            <Button type="submit" data-testid="account-authenticator-verify">
              Turn on
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                setError(null);
                restart();
              }}
              data-testid="account-authenticator-cancel"
            >
              Cancel
            </Button>
          </div>
        </form>
      )}
      <Outcome error={error} done={done} id="account-authenticator" />
    </section>
  );
}
