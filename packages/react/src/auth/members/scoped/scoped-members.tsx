import { type ReactNode, useEffect, useState } from "react";

import { Banner } from "@/components/banner";

import { type ScopeMembersApi, scopeMembersErrorMessage } from "./scope-api";
import type { KnownAnswer, ScopeEntry } from "./scope-contract";
import { type MembersPage, ScopeMembersScreen } from "./scope-members-screen";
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
  /** The host's trail above the title, e.g. Apps / Plant Manager / Members (app place). */
  breadcrumb?: ReactNode;
  /** The host's picture of the app, beside the title (decoration). */
  media?: ReactNode;
  nowSeconds?: () => number;
  /** The host's way to sign in again and come back to this page. When given, the
   *  step-up banner ("Sign in again to …") shows a "Sign in again" button that calls it.
   *  Without it, the banner has no button. */
  onSignInAgain?: () => void;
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
  breadcrumb,
  media,
  nowSeconds,
  onSignInAgain,
}: ScopedMembersProps) {
  if (place.kind === "platform")
    return (
      <ScopeMembersScreen
        page={{
          title: "Members of the platform",
          description:
            "The people who operate the platform. Their role here decides what they can do across every organisation.",
          roleColumn: "Platform role",
          inviteLabel: "Invite a person",
        }}
        api={api}
        scope={PLATFORM_ENTRY.scope}
        label={PLATFORM_ENTRY.label}
        knownMe={knownMe}
        nowSeconds={nowSeconds}
        onSignInAgain={onSignInAgain}
      />
    );
  return (
    <OrgScopedMembers
      api={api}
      place={place}
      knownMe={knownMe}
      knownScopes={knownScopes}
      breadcrumb={breadcrumb}
      media={media}
      nowSeconds={nowSeconds}
      onSignInAgain={onSignInAgain}
    />
  );
}

/** The org page's words for the scope the App filter shows (one scope at a time). */
function orgPage(org: ScopeEntry, app: ScopeEntry | undefined): MembersPage {
  if (app)
    return {
      title: `Members of ${org.label}`,
      description: `Showing the members of ${app.label}. Their role here is their role in ${app.label}.`,
      roleColumn: `Role in ${app.label}`,
      inviteLabel: `Invite to ${app.label}`,
      footnote: `Filtered to ${app.label}. A change here changes the person's role in ${app.label} only.`,
    };
  return {
    title: `Members of ${org.label}`,
    description:
      "The members of the organisation. A role in the organisation lets a member manage members and settings; it does not open an app's data. Owners are added to every app automatically.",
    roleColumn: "Organisation role",
    inviteLabel: "Invite a person",
    footnote:
      "This list shows the organisation's own members. To see the members of an app, choose the app.",
  };
}

function OrgScopedMembers({
  api,
  place,
  knownMe,
  knownScopes,
  breadcrumb,
  media,
  nowSeconds,
  onSignInAgain,
}: ScopedMembersProps & { place: Exclude<ScopePlace, { kind: "platform" }> }) {
  const org = place.org;
  /** The App filter on the org page: the app scope shown, or null for the org's own list. */
  const [chosen, setChosen] = useState<string | null>(null);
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
  const orgEntry = pickScope(load.scopes, { kind: "org", org });
  if (place.kind === "app")
    return (
      <ScopeMembersScreen
        page={{
          title: `Members of ${entry.label}`,
          description: `Their role in ${entry.label} decides what they can see and do in it.`,
          breadcrumb,
          media,
          roleColumn: "Role",
          inviteLabel: `Invite to ${entry.label}`,
          footnote:
            "Organisation owners are added to every app as Admin. An owner can leave an app, and stays out of it until invited again.",
        }}
        api={api}
        scope={entry.scope}
        label={entry.label}
        orgScope={orgEntry?.scope}
        knownMe={knownMe}
        nowSeconds={nowSeconds}
        onSignInAgain={onSignInAgain}
      />
    );
  // The org page: one scope at a time. The org's own list, or the app the filter names (read
  // as that app's screen, through the org). Never one read per app.
  const apps = load.scopes.filter((s) => s.kind === "app");
  const app = apps.find((s) => s.scope === chosen);
  const shown = app ?? entry;
  const appFilter = {
    value: app ? app.scope : entry.scope,
    options: [
      { value: entry.scope, label: "Organisation only" },
      ...apps.map((a) => ({ value: a.scope, label: a.label })),
    ],
    onChange: (value: string) =>
      setChosen(value === entry.scope ? null : value),
  };
  return (
    <ScopeMembersScreen
      key={shown.scope}
      page={{ ...orgPage(entry, app), breadcrumb, media, appFilter }}
      api={api}
      scope={shown.scope}
      label={shown.label}
      orgScope={app ? entry.scope : undefined}
      knownMe={knownMe}
      nowSeconds={nowSeconds}
      onSignInAgain={onSignInAgain}
    />
  );
}
