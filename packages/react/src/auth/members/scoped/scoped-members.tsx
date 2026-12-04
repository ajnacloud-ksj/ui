import { useEffect, useState } from "react";

import { Banner } from "@/components/banner";

import { type ScopeMembersApi, scopeMembersErrorMessage } from "./scope-api";
import type { ScopeEntry } from "./scope-contract";
import { ScopeMembersScreen } from "./scope-members-screen";
import { pickScope, type ScopePlace } from "./scope-rules";

export interface ScopedMembersProps {
  api: ScopeMembersApi;
  /** Where the host shows the screen. The scope id always comes from `GET /v1/scopes`. */
  place: ScopePlace;
  nowSeconds?: () => number;
}

/** The answer for one org (or the platform, `org` undefined); another org means loading. */
type ScopesLoad =
  | { org: string | undefined; state: "failed"; error: unknown }
  | { org: string | undefined; state: "ready"; scopes: ScopeEntry[] };

function describe(place: ScopePlace): string {
  if (place.kind === "platform") return "the platform";
  if (place.kind === "org") return `org ${place.org}`;
  return `app ${place.app} in org ${place.org}`;
}

/**
 * What a host places: it reads the scopes the person can open, picks the one for this place,
 * and opens its Members screen. A place the list does not have is an explicit state.
 */
export function ScopedMembers({ api, place, nowSeconds }: ScopedMembersProps) {
  const org = place.kind === "platform" ? undefined : place.org;
  const [load, setLoad] = useState<ScopesLoad | null>(null);
  useEffect(() => {
    let live = true;
    api.scopes(org).then(
      (scopes) => live && setLoad({ org, state: "ready", scopes }),
      (error: unknown) => live && setLoad({ org, state: "failed", error }),
    );
    return () => {
      live = false;
    };
  }, [api, org]);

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
  return (
    <ScopeMembersScreen
      api={api}
      scope={entry.scope}
      label={entry.label}
      nowSeconds={nowSeconds}
    />
  );
}
