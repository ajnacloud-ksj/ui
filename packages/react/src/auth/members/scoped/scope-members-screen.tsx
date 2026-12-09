import { useCallback, useEffect, useState } from "react";

import { Banner } from "@/components/banner";
import { Button } from "@/components/button";
import { Table } from "@/components/table";

import { ConfirmDialog, type ConfirmRequest } from "./confirm-dialog";
import {
  type ScopeMembersApi,
  ScopeMembersError,
  scopeMembersErrorMessage,
} from "./scope-api";
import type {
  AuditPage,
  InviteInput,
  Me,
  Membership,
  RoleDefinition,
  ScopeId,
} from "./scope-contract";
import { ScopeInviteDialog } from "./scope-invite-dialog";
import { ScopeMemberRow } from "./scope-member-row";
import {
  can,
  checkScope,
  ScopeContractError,
  stepUpFresh,
  validateMembers,
} from "./scope-rules";
import { STEP_UP_TICK_MS, systemClock, useClock } from "./use-clock";

export { STEP_UP_TICK_MS };

export interface ScopeMembersScreenProps {
  api: ScopeMembersApi;
  /** The scope id exactly as `GET /v1/scopes` gave it (never built by a host). */
  scope: ScopeId;
  /** The scope's name for a person, as `GET /v1/scopes` gave it. */
  label: string;
  /** An APP scope's parent org scope, as `GET /v1/scopes` gave it. An org owner or admin manages
   *  the app's members through the org (the cockpit's require_member_admin accepts the org grant):
   *  the app's own /me stays 404 not_member for them, so the screen reads the org's /me. */
  orgScope?: ScopeId;
  /** Where "Open <app>" goes after the person accepts their invitation (default: the host's
   *  home, which lists the app's tile once the membership is active). */
  openHref?: string;
  /** The clock in epoch seconds; a prop so tests can set it. */
  nowSeconds?: () => number;
}

/** The audit panel's own state: a failed audit read never fails the Members screen. */
type AuditState =
  | { state: "none" }
  | { state: "loading" }
  | { state: "ready"; page: AuditPage }
  | { state: "failed" };

interface Loaded {
  me: Me;
  /** The caller manages these members through the parent org; they are not a member here. */
  viaOrg: boolean;
  members: Membership[] | null;
  roles: RoleDefinition[] | null;
  audit: AuditState;
}

/** Read the audit trail once; a failure is the panel's "failed" state (no retry by itself). */
function readAudit(api: ScopeMembersApi, scope: ScopeId): Promise<AuditState> {
  return api.audit(scope).then(
    (page): AuditState => ({ state: "ready", page }),
    (): AuditState => ({ state: "failed" }),
  );
}

/** The answer for one scope; an answer for another scope means loading. */
type Load =
  | { scope: ScopeId; state: "failed"; error: unknown }
  | { scope: ScopeId; state: "ready"; data: Loaded };

/** What an org grant may do in its apps' member lists (the cockpit's gates.org_member_admin
 *  family); anything else the org grant holds (audit, settings) is not used here. */
const VIA_ORG_CAPABILITIES = new Set([
  "members.read",
  "members.invite",
  "members.role.assign",
  "members.suspend",
  "members.remove",
]);

/** The caller's answer for this scope: their own, or (for an app scope whose own answer is
 *  not_member) the org's, when the org grant lets them read the app's members. The org's role
 *  name is the actor's role here: org owner → the app owner's ceiling, org admin → the app
 *  admin's (cockpit service._org_ceiling); the roles offered come from the app's own list. */
async function readMe(
  api: ScopeMembersApi,
  scope: ScopeId,
  orgScope: ScopeId | undefined,
): Promise<{ me: Me; viaOrg: boolean }> {
  try {
    return { me: await api.me(scope), viaOrg: false };
  } catch (error) {
    const notMember =
      error instanceof ScopeMembersError && error.code === "not_member";
    if (!orgScope || !notMember) throw error;
    const org = await api.me(orgScope).catch(() => null);
    if (!org || !can(org, "members.read")) throw error;
    return {
      me: {
        scope,
        role_name: org.role_name,
        capabilities: org.capabilities.filter((c) =>
          VIA_ORG_CAPABILITIES.has(c),
        ),
        step_up_until: org.step_up_until,
      },
      viaOrg: true,
    };
  }
}

/** The sentence for a refused accept: the not-member answer means "no open invitation" here. */
function acceptMessage(error: unknown): string {
  if (error instanceof ScopeMembersError && error.code === "not_member")
    return "You have no open invitation here.";
  return scopeMembersErrorMessage(error);
}

async function loadScope(
  api: ScopeMembersApi,
  scope: ScopeId,
  orgScope: ScopeId | undefined,
) {
  const { me, viaOrg } = await readMe(api, scope, orgScope);
  const readMembers = can(me, "members.read");
  // The audit read is NOT awaited here: the members and roles show as soon as THEY answer,
  // and the audit panel fills in later (or says it could not load) on its own.
  const [members, roles] = await Promise.all([
    readMembers ? api.members(scope) : null,
    readMembers ? api.roles(scope) : null,
  ]);
  const audit: AuditState = can(me, "audit.read")
    ? { state: "loading" }
    : { state: "none" };
  return { me, viaOrg, members, roles, audit };
}

function scopeProblem(scope: ScopeId): string | null {
  try {
    checkScope(scope);
    return null;
  } catch (error) {
    return error instanceof ScopeContractError ? error.message : String(error);
  }
}

/**
 * ONE Members screen for any scope. can() on this scope's answer decides every element; an
 * unknown scope, role or status, and every refusal, is its own visible state (never a fallback).
 */
export function ScopeMembersScreen({
  api,
  scope,
  label,
  orgScope,
  openHref = "/",
  nowSeconds = systemClock,
}: ScopeMembersScreenProps) {
  const badScope = scopeProblem(scope);
  const [load, setLoad] = useState<Load | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<ConfirmRequest | null>(null);
  const [inviting, setInviting] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const now = useClock(nowSeconds);

  /** Put one audit answer into the screen, if the screen still shows this scope. */
  const setAudit = useCallback(
    (audit: AuditState) =>
      setLoad((current) =>
        current && current.scope === scope && current.state === "ready"
          ? { ...current, data: { ...current.data, audit } }
          : current,
      ),
    [scope],
  );

  const reload = useCallback(() => {
    if (badScope) return;
    loadScope(api, scope, orgScope).then(
      (data) => {
        setLoad({ scope, state: "ready", data });
        // The audit trail is read once, after the screen shows (never retried by itself).
        if (data.audit.state === "loading")
          void readAudit(api, scope).then(setAudit);
      },
      (error: unknown) => setLoad({ scope, state: "failed", error }),
    );
  }, [api, scope, orgScope, badScope, setAudit]);
  useEffect(reload, [reload]);

  /** "Try again" in the audit panel: ONE more audit read; the rest of the screen stays. */
  const retryAudit = useCallback(() => {
    setAudit({ state: "loading" });
    void readAudit(api, scope).then(setAudit);
  }, [api, scope, setAudit]);

  /** Confirm first; then run, show a refusal as its own notice, and reload. */
  const ask = (request: ConfirmRequest) =>
    setConfirming({
      ...request,
      run: async () => {
        try {
          await request.run();
          setNotice(null);
        } catch (error) {
          setNotice(scopeMembersErrorMessage(error));
        }
        reload();
      },
    });

  /** Accept the caller's own invitation here; any refusal is its own notice. */
  const accept = () =>
    api.accept(scope).then(
      () => {
        setNotice(null);
        setAccepted(true);
        reload();
      },
      (error: unknown) => setNotice(acceptMessage(error)),
    );
  const acceptButton = (
    <Button
      variant="outline"
      onClick={() => void accept()}
      data-testid="scope-members-accept"
    >
      Accept the invitation
    </Button>
  );
  /** For an invited colleague this page is the first screen: after the accept, say where to go. */
  const acceptedBanner = accepted && (
    <div className="space-y-2" data-testid="scope-members-accepted">
      <Banner variant="neutral" title={`You are now a member of ${label}.`} />
      <a className="text-sm font-medium underline" href={openHref}>
        {`Open ${label}`}
      </a>
    </div>
  );
  const noticeBanner = notice && (
    <Banner
      variant="destructive"
      data-testid="scope-members-notice"
      title={notice}
    />
  );

  const title = `Members: ${label}`;
  if (badScope)
    return (
      <Banner
        variant="destructive"
        data-testid="scope-members-error"
        title="This page cannot open"
        description={badScope}
      />
    );
  if (!load || load.scope !== scope)
    return accepted ? <>{acceptedBanner}</> : <p>Loading members…</p>;
  if (
    load.state === "failed" &&
    load.error instanceof ScopeMembersError &&
    load.error.code === "not_member"
  )
    return (
      <section className="space-y-3" aria-label="Members">
        {acceptedBanner}
        <Banner
          variant="neutral"
          data-testid="scope-members-not-member"
          title={title}
          description={`You are not a member of ${label}.`}
        />
        <p className="text-sm" data-testid="scope-members-accept-hint">
          {`If you have been invited to ${label}, press Accept the invitation to start.`}
        </p>
        {acceptButton}
        {noticeBanner}
      </section>
    );
  if (load.state === "failed")
    return (
      <Banner
        variant="destructive"
        data-testid="scope-members-error"
        title={title}
        description={scopeMembersErrorMessage(load.error)}
      />
    );

  const { me, viaOrg, members, roles, audit } = load.data;
  if (!members || !roles)
    return (
      <Banner
        variant="neutral"
        data-testid="scope-members-no-permission"
        title={title}
        description="You do not have the permission to see the members here."
      />
    );

  const fresh = stepUpFresh(me, now);
  const actorRole = roles.find((r) => r.name === me.role_name);
  const problems = validateMembers(members, roles);
  const broken = new Set(problems.map((p) => p.sub));
  const invite = (input: InviteInput) => {
    setInviting(false);
    ask({
      title: "Invite a person",
      description: `${input.email} is invited as ${input.role_name}. The invitation ends after ${input.expires_in_days} day(s).`,
      confirmText: "Invite",
      run: async () => {
        await api.invite(scope, input);
      },
    });
  };

  return (
    <section className="space-y-4" aria-label="Members">
      {acceptedBanner}
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">{title}</h2>
        {can(me, "members.invite") && (
          <Button
            disabled={!fresh || !actorRole}
            onClick={() => setInviting(true)}
            data-testid="scope-members-invite"
          >
            Invite a person
          </Button>
        )}
      </header>
      {viaOrg && (
        <div className="space-y-2">
          <Banner
            variant="neutral"
            data-testid="scope-members-via-org"
            title={`You manage the members of ${label} through the organisation.`}
            description={`You are not a member of ${label} yourself. To use it, invite yourself with a role, then accept the invitation.`}
          />
          {acceptButton}
        </div>
      )}
      {!actorRole && (
        <Banner
          variant="destructive"
          data-testid="scope-members-actor-role-unknown"
          title={`Your own role (${me.role_name}) is not defined here: no change is offered.`}
        />
      )}
      {!fresh && (
        <Banner
          variant="warning"
          data-testid="scope-members-reauth"
          title={scopeMembersErrorMessage(new ScopeMembersError("reauth"))}
        />
      )}
      {problems.length > 0 && (
        <Banner
          variant="destructive"
          data-testid="scope-members-contract-problems"
          title="Some members cannot be shown correctly"
          description={problems
            .map(
              (p) =>
                `${p.sub}: ${p.problem === "unknown_role" ? "unknown role" : "unknown status"} "${p.value}"`,
            )
            .join(" · ")}
        />
      )}
      {notice && (
        <Banner
          variant="destructive"
          data-testid="scope-members-notice"
          title={notice}
        />
      )}
      <Table>
        <Table.Header>
          <Table.Row>
            <Table.Head>Person</Table.Head>
            <Table.Head>Role</Table.Head>
            <Table.Head>Status</Table.Head>
            <Table.Head>Actions</Table.Head>
          </Table.Row>
        </Table.Header>
        <Table.Body>
          {members.map((m) => (
            <ScopeMemberRow
              key={m.sub}
              api={api}
              scope={scope}
              member={m}
              me={me}
              actorBase={actorRole?.base}
              roles={roles}
              readOnly={broken.has(m.sub) || !actorRole}
              fresh={fresh}
              ask={ask}
            />
          ))}
        </Table.Body>
      </Table>
      {audit.state === "loading" && (
        <section aria-label="Audit trail" data-testid="scope-members-audit">
          <h3 className="text-sm font-semibold">Audit trail</h3>
          <p className="text-sm" role="status">
            Loading the audit trail…
          </p>
        </section>
      )}
      {audit.state === "failed" && (
        <section aria-label="Audit trail" data-testid="scope-members-audit">
          <h3 className="text-sm font-semibold">Audit trail</h3>
          <p className="text-sm">The audit trail could not load.</p>
          <Button
            variant="outline"
            size="sm"
            data-testid="scope-members-audit-retry"
            onClick={retryAudit}
          >
            Try again
          </Button>
        </section>
      )}
      {audit.state === "ready" && (
        <section aria-label="Audit trail" data-testid="scope-members-audit">
          <h3 className="text-sm font-semibold">Audit trail</h3>
          <ul className="text-sm">
            {audit.page.entries.map((e, i) => (
              <li key={`${e.at}-${i}`}>
                {e.at} · {e.actor} · {e.action}
                {e.target ? ` · ${e.target}` : ""}
              </li>
            ))}
          </ul>
        </section>
      )}
      {inviting && actorRole && (
        <ScopeInviteDialog
          open
          actorBase={actorRole.base}
          roles={roles}
          onOpenChange={setInviting}
          onSubmit={invite}
        />
      )}
      <ConfirmDialog request={confirming} onClose={() => setConfirming(null)} />
    </section>
  );
}
