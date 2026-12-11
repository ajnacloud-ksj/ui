import { type ReactNode, useId, useState } from "react";

import { Badge } from "@/components/badge";
import { Banner } from "@/components/banner";
import { Button } from "@/components/button";

import {
  ConfirmDialog,
  type ConfirmRequest,
} from "../members/scoped/confirm-dialog";
import type { PasswordPolicy } from "../signin/http";
import {
  type AccountApi,
  AccountError,
  accountErrorMessage,
} from "./account-api";
import { AuthenticatorSection } from "./account-authenticator";
import type { Profile } from "./account-contract";
import { PasswordSection } from "./account-sections";

const CARD =
  "flex flex-col gap-4 rounded-ajna-lg border border-ajna-border bg-ajna-card p-5";

/** One row of the Sign-in card: what it is, a line on what it needs, and its one action. */
function Row({
  title,
  hint,
  action,
  children,
}: {
  title: ReactNode;
  hint: string;
  action: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 border-t border-ajna-border pt-4 first-of-type:border-t-0 first-of-type:pt-0">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-[1_1_14rem]">
          <div className="flex flex-wrap items-center gap-2 text-sm font-semibold">
            {title}
          </div>
          <p className="m-0 mt-1 text-sm text-ajna-muted-foreground">{hint}</p>
        </div>
        {action}
      </div>
      {children}
    </div>
  );
}

export interface SignInCardProps {
  api: AccountApi;
  profile: Profile;
  policy: PasswordPolicy | null;
  show: { password: boolean; authenticator: boolean };
  /** Given: the row "Sign out everywhere" shows, and the host takes the person on after it. */
  onSignedOutEverywhere?: () => void;
  /** The host's way to sign in again and come back. Given: a step-up refusal (reauth) of this
   *  screen's own changes shows a "Sign in again" button that calls it. */
  onSignInAgain?: () => void;
  onChanged: () => void;
}

/**
 * The Sign-in card of the board: the password, the authenticator and Sign out everywhere, each a
 * row with one action. A row's form opens from its action; Sign out everywhere is confirmed.
 */
export function SignInCard({
  api,
  profile,
  policy,
  show,
  onSignedOutEverywhere,
  onSignInAgain,
  onChanged,
}: SignInCardProps) {
  const id = useId();
  const [open, setOpen] = useState<"password" | "authenticator" | null>(null);
  const [confirming, setConfirming] = useState<ConfirmRequest | null>(null);
  const [signOutError, setSignOutError] = useState<string | null>(null);
  // The sign-out was refused for an old sign-in: its banner offers the host's Sign in again.
  const [reauth, setReauth] = useState(false);
  const toggle = (row: "password" | "authenticator") =>
    setOpen((now) => (now === row ? null : row));

  return (
    <section aria-labelledby={`${id}-signin`} className={CARD}>
      <h2 id={`${id}-signin`} className="m-0 text-base font-semibold">
        Sign-in
      </h2>
      {show.password && (
        <Row
          title="Password"
          hint="You need your current password to change it."
          action={
            <Button
              variant="outline"
              aria-expanded={open === "password"}
              onClick={() => toggle("password")}
              data-testid="account-password-open"
            >
              Change the password
            </Button>
          }
        >
          {open === "password" && <PasswordSection api={api} policy={policy} />}
        </Row>
      )}
      {show.authenticator && (
        <Row
          title={
            <>
              <span>Authenticator app</span>
              <Badge
                variant={profile.has_authenticator ? "success" : "outline"}
                data-testid="account-authenticator-state"
              >
                {profile.has_authenticator ? "Set up" : "Not set up"}
              </Badge>
            </>
          }
          hint={
            profile.has_authenticator
              ? "To replace it, you need your password, a code from the current app, and a sign-in from the last hour."
              : "To set one up, you need your password and a sign-in from the last hour."
          }
          action={
            <Button
              variant="outline"
              aria-expanded={open === "authenticator"}
              onClick={() => toggle("authenticator")}
              data-testid="account-authenticator-open"
            >
              {profile.has_authenticator
                ? "Replace the authenticator"
                : "Set up an authenticator"}
            </Button>
          }
        >
          {open === "authenticator" && (
            <AuthenticatorSection
              api={api}
              profile={profile}
              onChanged={onChanged}
              onSignInAgain={onSignInAgain}
            />
          )}
        </Row>
      )}
      {onSignedOutEverywhere && (
        <Row
          title="Sign out everywhere"
          hint="Ends your sessions on every device, this one too."
          action={
            <Button
              variant="outline"
              className="border-ajna-destructive bg-transparent text-ajna-destructive-text"
              data-testid="account-sign-out-everywhere"
              onClick={() =>
                setConfirming({
                  title: "Sign out everywhere",
                  description:
                    "Every session ends, this one too. You sign in again here.",
                  confirmText: "Sign out everywhere",
                  destructive: true,
                  testId: "account-confirm",
                  notice: "email",
                  run: async () => {
                    try {
                      await api.signOutEverywhere();
                    } catch (failure) {
                      setSignOutError(accountErrorMessage(failure));
                      setReauth(
                        failure instanceof AccountError &&
                          failure.code === "reauth",
                      );
                      return;
                    }
                    setSignOutError(null);
                    // Every session ended, this one too: the host takes the person on.
                    onSignedOutEverywhere();
                  },
                })
              }
            >
              Sign out everywhere
            </Button>
          }
        >
          {signOutError && (
            <Banner
              variant={reauth ? "warning" : "destructive"}
              size="sm"
              data-testid="account-sessions-error"
              title={signOutError}
              action={
                reauth && onSignInAgain ? (
                  <Banner.Action onClick={onSignInAgain}>
                    Sign in again
                  </Banner.Action>
                ) : undefined
              }
            />
          )}
        </Row>
      )}
      <ConfirmDialog request={confirming} onClose={() => setConfirming(null)} />
    </section>
  );
}
