import { type FormEvent, useId, useState } from "react";

import { Banner } from "@/components/banner";
import { Button } from "@/components/button";
import { Field, FieldLabel } from "@/components/field";
import { PasswordInput } from "@/components/password-input";

import {
  ConfirmDialog,
  type ConfirmRequest,
} from "../members/scoped/confirm-dialog";
import { AuthenticatorQr, CodeField } from "../shared/authenticator-parts";
import {
  type AccountApi,
  AccountError,
  accountErrorMessage,
} from "./account-api";
import type {
  AuthenticatorProof,
  AuthenticatorSetup,
  Profile,
} from "./account-contract";

interface AuthenticatorSectionProps {
  api: AccountApi;
  profile: Profile;
  onChanged: () => void;
  /** The host's way to sign in again and come back. Given: a step-up refusal (reauth) of this
   *  screen's own changes shows a "Sign in again" button that calls it. */
  onSignInAgain?: () => void;
}

/**
 * Add or replace the authenticator. The step-up is a sign-in within the last hour (the server
 * answers `reauth` otherwise) and a re-proof: the current password, plus the current code when
 * one exists. A replace is confirmed first. There is no "remove".
 */
export function AuthenticatorSection({
  api,
  profile,
  onChanged,
  onSignInAgain,
}: AuthenticatorSectionProps) {
  const id = useId();
  const [setup, setSetup] = useState<AuthenticatorSetup | null>(null);
  const [confirming, setConfirming] = useState<ConfirmRequest | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The refusal was the step-up (an old sign-in): the banner offers the host's Sign in again.
  const [reauth, setReauth] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  async function begin(proof: AuthenticatorProof) {
    try {
      setSetup(await api.beginAuthenticator(proof));
      setError(null);
      setDone(null);
    } catch (failure) {
      setError(accountErrorMessage(failure));
      setReauth(failure instanceof AccountError && failure.code === "reauth");
    }
  }
  /** The re-proof: the current password, plus the current code when one exists. */
  function start(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const proof: AuthenticatorProof = {
      password: String(data.get("password") ?? ""),
      ...(profile.has_authenticator
        ? { code: String(data.get("current_code") ?? "") }
        : {}),
    };
    // The typed password and code never stay on the page after an attempt.
    form.reset();
    if (!profile.has_authenticator) return void begin(proof);
    setConfirming({
      title: "Replace the authenticator",
      description:
        "Your current authenticator app stops working when the new one is on.",
      confirmText: "Replace",
      destructive: true,
      testId: "account-confirm",
      notice: "email",
      run: () => begin(proof),
    });
  }
  /** The set-up and its secret leave the page. */
  const restart = () => setSetup(null);

  async function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const code = String(new FormData(event.currentTarget).get("code") ?? "");
    try {
      await api.verifyAuthenticator(code);
    } catch (failure) {
      setError(accountErrorMessage(failure));
      setReauth(failure instanceof AccountError && failure.code === "reauth");
      // A wrong code can be typed again; any other refusal ends this set-up.
      const retry =
        failure instanceof AccountError && failure.code === "code_mismatch";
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
    <div className="space-y-3">
      {setup === null ? (
        <form className="space-y-3" onSubmit={start}>
          <Field>
            <FieldLabel htmlFor={`${id}-password`}>Current password</FieldLabel>
            <PasswordInput
              id={`${id}-password`}
              name="password"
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
            Continue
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
      {error && (
        <Banner
          variant={reauth ? "warning" : "destructive"}
          size="sm"
          data-testid="account-authenticator-error"
          title={error}
          action={
            reauth && onSignInAgain ? (
              <Banner.Action onClick={onSignInAgain}>
                Sign in again
              </Banner.Action>
            ) : undefined
          }
        />
      )}
      {done && (
        <Banner
          variant="success"
          size="sm"
          data-testid="account-authenticator-done"
          title={done}
        />
      )}
      <ConfirmDialog request={confirming} onClose={() => setConfirming(null)} />
    </div>
  );
}
