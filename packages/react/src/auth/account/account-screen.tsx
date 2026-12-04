import { useCallback, useEffect, useState } from "react";

import { Banner } from "@/components/banner";

import type { PasswordPolicy } from "../signin/http";
import { type AccountApi, accountErrorMessage } from "./account-api";
import type {
  AccountMembership,
  AccountSession,
  Profile,
} from "./account-contract";
import { MembershipsSection, SessionsSection } from "./account-lists";
import {
  AuthenticatorSection,
  PasswordSection,
  ProfileSection,
} from "./account-sections";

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
}

interface Loaded {
  profile: Profile;
  sessions: AccountSession[] | null;
  memberships: AccountMembership[] | null;
}

type Load =
  { state: "failed"; error: unknown } | { state: "ready"; data: Loaded };

const ALL: Required<AccountParts> = {
  profile: true,
  password: true,
  authenticator: true,
  sessions: true,
  memberships: true,
};

/**
 * ONE My account screen: the person's own profile, password, authenticator, sessions and
 * memberships. Every failure is its own sentence; nothing is guessed.
 */
export function AccountScreen({
  api,
  passwordPolicy,
  parts = ALL,
  onOpenMembership,
}: AccountScreenProps) {
  const show = { ...ALL, ...parts };
  const [load, setLoad] = useState<Load | null>(null);
  const reload = useCallback(() => {
    Promise.all([
      api.profile(),
      show.sessions ? api.sessions() : null,
      show.memberships ? api.memberships() : null,
    ]).then(
      ([profile, sessions, memberships]) =>
        setLoad({ state: "ready", data: { profile, sessions, memberships } }),
      (error: unknown) => setLoad({ state: "failed", error }),
    );
  }, [api, show.sessions, show.memberships]);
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
  const { profile, sessions, memberships } = load.data;
  return (
    <section aria-label="My account" className="space-y-8">
      <h2 className="text-lg font-semibold">My account</h2>
      {show.profile && (
        <ProfileSection api={api} profile={profile} onChanged={reload} />
      )}
      {show.password && <PasswordSection api={api} policy={passwordPolicy} />}
      {show.authenticator && (
        <AuthenticatorSection api={api} profile={profile} onChanged={reload} />
      )}
      {sessions && (
        <SessionsSection api={api} sessions={sessions} onChanged={reload} />
      )}
      {memberships && (
        <MembershipsSection
          memberships={memberships}
          onOpen={onOpenMembership}
        />
      )}
    </section>
  );
}
