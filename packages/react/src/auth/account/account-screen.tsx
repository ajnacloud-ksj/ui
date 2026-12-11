import { useCallback, useEffect, useState } from "react";

import { Banner } from "@/components/banner";
import { PageHeader } from "@/components/page-header";

import { initials } from "../members/scoped/member-time";
import type { PasswordPolicy } from "../signin/http";
import { type AccountApi, accountErrorMessage } from "./account-api";
import type { AccountMembership, Profile } from "./account-contract";
import { MembershipsSection, SessionsSection } from "./account-lists";
import { ProfileSection } from "./account-sections";
import { SignInCard } from "./account-signin-card";

/** Which parts a host shows. The portal shows all; a host may leave parts out. */
export interface AccountParts {
  profile?: boolean;
  password?: boolean;
  authenticator?: boolean;
  sessions?: boolean;
  memberships?: boolean;
}

export interface AccountScreenProps {
  api: AccountApi;
  /** `passwordPolicy` of `GET /v1/auth/config` (null: the server checks the rule). */
  passwordPolicy: PasswordPolicy | null;
  parts?: AccountParts;
  onOpenMembership?: (membership: AccountMembership) => void;
  /** Where the person goes after "Sign out everywhere" (e.g. the host's sign-out, then its
   *  sign-in page): their sessions on every device end, this one too. The Sign-in card shows
   *  "Sign out everywhere" ONLY when the host gives this: the host serves
   *  POST /v1/me/sign-out-everywhere and owns where the person lands. */
  onSignedOutEverywhere?: () => void;
  /** The host's way to sign in again and come back. Given: a step-up refusal (reauth) of this
   *  screen's own changes shows a "Sign in again" button that calls it. */
  onSignInAgain?: () => void;
}

type Load =
  { state: "failed"; error: unknown } | { state: "ready"; profile: Profile };

const ALL: Required<AccountParts> = {
  profile: true,
  password: true,
  authenticator: true,
  sessions: true,
  memberships: true,
};

/**
 * ONE My account screen, as the approved v3 board: the profile and the sign-in (password,
 * authenticator, sign out everywhere) on the left, the places where the person is a member on
 * the right, and the sessions when the host shows them. Every failure is its own sentence;
 * nothing is guessed.
 */
export function AccountScreen({
  api,
  passwordPolicy,
  parts = ALL,
  onOpenMembership,
  onSignedOutEverywhere,
  onSignInAgain,
}: AccountScreenProps) {
  const show = { ...ALL, ...parts };
  const [load, setLoad] = useState<Load | null>(null);
  const reload = useCallback(() => {
    api.profile().then(
      (profile) => setLoad({ state: "ready", profile }),
      (error: unknown) => setLoad({ state: "failed", error }),
    );
  }, [api]);
  useEffect(reload, [reload]);

  if (load === null) return <p>Loading your account…</p>;
  if (load.state === "failed")
    return (
      <Banner
        variant="destructive"
        data-testid="account-error"
        title="My account"
        description={accountErrorMessage(load.error)}
      />
    );
  const { profile } = load;
  const signIn =
    show.password || show.authenticator || onSignedOutEverywhere !== undefined;
  return (
    <section aria-label="My account" className="space-y-5">
      <PageHeader
        title="My account"
        description="Your name, your sign-in, and the places where you are a member."
        media={
          <span
            aria-hidden="true"
            className="flex h-12 w-12 items-center justify-center rounded-full bg-ajna-muted text-base font-bold"
          >
            {initials(profile.name || profile.email)}
          </span>
        }
      />
      <div className="grid items-start gap-5 [grid-template-columns:repeat(auto-fit,minmax(min(100%,22rem),1fr))]">
        <div className="flex min-w-0 flex-col gap-5">
          {show.profile && (
            <ProfileSection api={api} profile={profile} onChanged={reload} />
          )}
          {signIn && (
            <SignInCard
              api={api}
              profile={profile}
              policy={passwordPolicy}
              show={{
                password: show.password,
                authenticator: show.authenticator,
              }}
              onSignedOutEverywhere={onSignedOutEverywhere}
              onSignInAgain={onSignInAgain}
              onChanged={reload}
            />
          )}
          {show.sessions && <SessionsSection api={api} />}
        </div>
        {show.memberships && (
          <MembershipsSection api={api} onOpen={onOpenMembership} />
        )}
      </div>
    </section>
  );
}
