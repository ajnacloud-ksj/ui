import { useEffect, useState } from "react";

import { Banner } from "@/components/banner";

import { type ScopeMembersApi, scopeMembersErrorMessage } from "./scope-api";
import type { KnownAnswer, ScopeEntry } from "./scope-contract";
import { ScopeMembersScreen } from "./scope-members-screen";
import { pickScope, type ScopePlace } from "./scope-rules";

export interface ScopedMembersProps {
  api: ScopeMembersApi;
  /** Where the host shows the screen. The scope id always comes from `GET /v1/scopes`. */
  place: ScopePlace;
  /** The /me answers the host already read in this page load (see ScopeMembersScreen). */
  knownMe?: readonly KnownAnswer[];
  /** The `GET /v1/scopes?org=` answer the host already read in this page load (its nav).
   *  Used only for the same org; without it, or for another org, the screen reads it once. */
  knownScopes?: KnownScopes;
  nowSeconds?: () => number;
}

/** A host's `GET /v1/scopes?org=<org>` answer, with the org it was read for. */
export interface KnownScopes {
  org: string;
  scopes: readonly ScopeEntry[];
}

/** The answer for one org (or the platform, `org` undefined); another org means loading. */
type ScopesLoad =
  | { org: string; state: "failed"; error: unknown }
  | { org: string; state: "ready"; scopes: readonly ScopeEntry[] };

function describe(place: ScopePlace): string {
  if (place.kind === "platform") return "the platform";
  if (place.kind === "org") return `org ${place.org}`;
  return `app ${place.app} in org ${place.org}`;
}

/**
 * What a host places: it reads the scopes the person can open, picks the one for this place,
 * and opens its Members screen. A place the list does not have is an explicit state.
 */
/** The platform's scope: the contract's fixed id. The cockpit lists scopes only per org
 *  (`GET /v1/scopes?org=`), so the platform is never looked up (never an empty org). */
const PLATFORM_ENTRY: ScopeEntry = {
  scope: "platform",
  kind: "platform",
  label: "Platform",
};

export function ScopedMembers({
  api,
  place,
  knownMe,
  knownScopes,
  nowSeconds,
}: ScopedMembersProps) {
  if (place.kind === "platform")
    return (
      <ScopeMembersScreen
        api={api}
        scope={PLATFORM_ENTRY.scope}
        label={PLATFORM_ENTRY.label}
        knownMe={knownMe}
        nowSeconds={nowSeconds}
      />
    );
  return (
    <OrgScopedMembers
      api={api}
      place={place}
      knownMe={knownMe}
      knownScopes={knownScopes}
      nowSeconds={nowSeconds}
    />
  );
}

function OrgScopedMembers({
  api,
  place,
  knownMe,
  knownScopes,
  nowSeconds,
}: ScopedMembersProps & { place: Exclude<ScopePlace, { kind: "platform" }> }) {
  const org = place.org;
  const hostList = knownScopes?.org === org ? knownScopes.scopes : null;
  const [fetched, setLoad] = useState<ScopesLoad | null>(null);
  const load: ScopesLoad | null = hostList
    ? { org, state: "ready", scopes: hostList }
    : fetched;
  useEffect(() => {
    if (hostList) return;
    let live = true;
    api.scopes(org).then(
      (scopes) => live && setLoad({ org, state: "ready", scopes }),
      (error: unknown) => live && setLoad({ org, state: "failed", error }),
    );
    return () => {
      live = false;
    };
  }, [api, org, hostList]);

  if (!load || load.org !== org) return <p>Loading members…</p>;
  if (load.state === "failed")
    return (
      <Banner
        variant="destructive"
        data-testid="scope-members-error"
        title="Members"
        description={scopeMembersErrorMessage(load.error)}
      />
    );
  const entry = pickScope(load.scopes, place);
  if (!entry)
    return (
      <Banner
        variant="destructive"
        data-testid="scope-members-error"
        title="Members"
        description={`You cannot open the members of ${describe(place)}, or it does not exist.`}
      />
    );
  // An app's parent org scope, from the same list (ui #68): an org owner or admin manages the
  // app's members through the org. Never built here: absent from the list, nothing is read.
  const orgScope =
    place.kind === "app"
      ? pickScope(load.scopes, { kind: "org", org })?.scope
      : undefined;
  return (
    <ScopeMembersScreen
      api={api}
      scope={entry.scope}
      label={entry.label}
      orgScope={orgScope}
      knownMe={knownMe}
      nowSeconds={nowSeconds}
    />
  );
}
