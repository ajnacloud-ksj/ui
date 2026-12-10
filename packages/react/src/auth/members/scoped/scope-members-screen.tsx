import { useCallback, useEffect, useRef, useState } from "react";

import { ActivityLog } from "@/components/activity-log";
import { Banner } from "@/components/banner";
import { Button } from "@/components/button";
import { Table } from "@/components/table";

import { ConfirmDialog, type ConfirmRequest } from "./confirm-dialog";
import { membershipActivity } from "./scope-activity";
import {
  isSlowAnswer,
  type ScopeMembersApi,
  ScopeMembersError,
  scopeMembersErrorCode,
  scopeMembersErrorMessage,
  SLOW_CHANGE_MESSAGE,
} from "./scope-api";
import type {
  AuditPage,
  InviteInput,
  KnownAnswer,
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

/** After this long without the first answer, "Loading members…" says "Still loading…". */
export const STILL_LOADING_AFTER_MS = 8000;

/** A notice above the list; `code` goes on the banner's attribute, never in its text. */
interface Notice {
  text: string;
  code: string | null;
  slow: boolean;
}

/** The ONE log line of a failed call: the code a person never reads, for the reports. */
function logFailure(what: string, error: unknown): void {
  console.error(`Members: ${what} failed (${scopeMembersErrorCode(error)})`);
}

/** The notice for a change that failed: a slow answer says to check the list (it may be done). */
function changeNotice(error: unknown, text: (e: unknown) => string): Notice {
  logFailure("a change", error);
  const slow = isSlowAnswer(error);
  return {
    text: slow ? SLOW_CHANGE_MESSAGE : text(error),
    code: scopeMembersErrorCode(error),
    slow,
  };
}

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
  /** The /me answers the host already read in THIS page load (e.g. the portal's org access
   *  gate holds the org's). The screen uses an answer for its scope id instead of reading it
   *  again, so each scope's /me is read once per load. Pass only answers from the current load:
   *  never stored, never kept across a navigation or a sign-in change. Without it the screen
   *  reads each /me itself, once. */
  knownMe?: readonly KnownAnswer[];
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
/** One answer per scope: the host's for this load if it gave one (and ``fresh`` is false),
 *  else ONE read. ``fresh``: the screen's own scope changed here (an accept, a role change,
 *  suspend or remove), so its answer is read again; the server decides every action anyway,
 *  this keeps the buttons from outliving the permission (display only). */
function answerFor(
  api: ScopeMembersApi,
  scope: ScopeId,
  known: readonly KnownAnswer[] | undefined,
  fresh: boolean,
): Promise<Me> {
  const given = fresh ? undefined : known?.find((m) => m.scope === scope);
  if (!given) return api.me(scope);
  return "refused" in given
    ? Promise.reject(given.refused)
    : Promise.resolve(given);
}

async function readMe(
  api: ScopeMembersApi,
  scope: ScopeId,
  orgScope: ScopeId | undefined,
  known: readonly KnownAnswer[] | undefined,
  fresh: boolean,
): Promise<{ me: Me; viaOrg: boolean }> {
  try {
    return { me: await answerFor(api, scope, known, fresh), viaOrg: false };
  } catch (error) {
    const notMember =
      error instanceof ScopeMembersError && error.code === "not_member";
    if (!orgScope || !notMember) throw error;
    // The org answer does not change with a change in the app scope: the host's stays valid.
    const org = await answerFor(api, orgScope, known, false).catch(() => null);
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

/** ``kept``: the caller's answer is unchanged (after an invite), so only the lists are read. */
async function loadScope(
  api: ScopeMembersApi,
  scope: ScopeId,
  orgScope: ScopeId | undefined,
  known: readonly KnownAnswer[] | undefined,
  after: "load" | "fresh" | { me: Me; viaOrg: boolean },
) {
  const { me, viaOrg } =
    typeof after === "object"
      ? after
      : await readMe(api, scope, orgScope, known, after === "fresh");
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
  knownMe,
  openHref = "/",
  nowSeconds = systemClock,
}: ScopeMembersScreenProps) {
  const badScope = scopeProblem(scope);
  const [load, setLoad] = useState<Load | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  /** The scope whose first read has run past STILL_LOADING_AFTER_MS. */
  const [slowScope, setSlowScope] = useState<ScopeId | null>(null);
  /** Only the newest read's answer is shown: a late answer of an earlier read is dropped. */
  const readSeq = useRef(0);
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

  /** "load": the first read (the host's answers apply); "fresh": this scope's /me again;
   *  "members": the caller's answer is kept, only the lists are read again. */
  /** The caller's answer of this load, for the reload after an invite (it does not change). */
  const answerRef = useRef<{ scope: ScopeId; me: Me; viaOrg: boolean } | null>(
    null,
  );
  const reload = useCallback(
    (how: "load" | "fresh" | "members" = "load") => {
      if (badScope) return;
      const current =
        answerRef.current?.scope === scope ? answerRef.current : null;
      const after =
        how === "members" && current
          ? { me: current.me, viaOrg: current.viaOrg }
          : how === "members"
            ? "fresh"
            : how;
      const seq = ++readSeq.current;
      loadScope(api, scope, orgScope, knownMe, after).then(
        (data) => {
          if (seq !== readSeq.current) return;
          answerRef.current = { scope, me: data.me, viaOrg: data.viaOrg };
          setLoad({ scope, state: "ready", data });
          // The audit trail is read once, after the screen shows (never retried by itself).
          if (data.audit.state === "loading")
            void readAudit(api, scope).then(setAudit);
        },
        (error: unknown) => {
          if (seq !== readSeq.current) return;
          if (!(
            error instanceof ScopeMembersError && error.code === "not_member"
          ))
            logFailure("the list read", error);
          setLoad({ scope, state: "failed", error });
        },
      );
    },
    [api, scope, orgScope, knownMe, badScope, setAudit],
  );
  // The first read of this load only (a later knownMe from the host does not re-run it).
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => reload("load"), [api, scope, orgScope, badScope]);

  const waiting = !badScope && (!load || load.scope !== scope);
  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => setSlowScope(scope), STILL_LOADING_AFTER_MS);
    return () => clearTimeout(timer);
  }, [waiting, scope]);
  const stillLoading = waiting && slowScope === scope;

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
          setNotice(changeNotice(error, scopeMembersErrorMessage));
        }
        reload(request.keepsMe ? "members" : "fresh");
      },
    });

  /** Accept the caller's own invitation here; any refusal is its own notice. A slow answer
   *  (the accept may have been done) says so and reads this scope again: the person ends
   *  either accepted or looking at the true state, never at a guess. */
  const accept = () =>
    api.accept(scope).then(
      () => {
        setNotice(null);
        setAccepted(true);
        reload("fresh");
      },
      (error: unknown) => {
        const next = changeNotice(error, acceptMessage);
        setNotice(next);
        if (next.slow) reload("fresh");
      },
    );
  // The hint goes with the button wherever the button shows (the via-org state too: an owner
  // who has just invited itself is not a member yet, and the cockpit's /me says 404 for it).
  const acceptHint = (
    <p className="text-sm" data-testid="scope-members-accept-hint">
      {`If you have been invited to ${label}, press Accept the invitation to start.`}
    </p>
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
      variant={notice.slow ? "warning" : "destructive"}
      data-testid="scope-members-notice"
      data-error-code={notice.code ?? undefined}
      title={notice.text}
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
    return accepted ? (
      <>{acceptedBanner}</>
    ) : (
      <p>{stillLoading ? "Still loading…" : "Loading members…"}</p>
    );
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
        {acceptHint}
        {acceptButton}
        {noticeBanner}
      </section>
    );
  if (load.state === "failed")
    return (
      <section className="space-y-3" aria-label="Members">
        {acceptedBanner}
        <Banner
          variant="destructive"
          data-testid="scope-members-error"
          data-error-code={scopeMembersErrorCode(load.error)}
          title={title}
          description={scopeMembersErrorMessage(load.error)}
        />
        {noticeBanner}
      </section>
    );

  const { me, viaOrg, members, roles, audit } = load.data;
  // An ACTIVE record here (this scope's own answer) without members.read: a member or viewer,
  // e.g. the invited colleague after the accept, opening the invitation mail's link again
  // (record 2, A.4). Say what is true and how to open it; never only "no permission".
  if (!members || !roles)
    return (
      <section className="space-y-2" aria-label="Members">
        {acceptedBanner || (
          <div className="space-y-2" data-testid="scope-members-member">
            <Banner
              variant="neutral"
              title={`You are a member of ${label}.`}
              description={`Your role here is ${me.role_name}. Seeing the members needs a role that manages them.`}
            />
            <a
              className="text-sm font-medium underline"
              href={openHref}
              data-testid="scope-members-open"
            >
              {`Open ${label}`}
            </a>
          </div>
        )}
        {noticeBanner}
      </section>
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
      keepsMe: true,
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
            description={`You are not a member of ${label} yourself. To use it: 1. Invite yourself with a role. 2. Press "Accept the invitation".`}
          />
          {acceptHint}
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
      {noticeBanner}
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
          <ActivityLog
            label="Audit trail entries"
            dayHeadingLevel={4}
            items={membershipActivity(audit.page.entries, {
              members,
              where: (s) => (s === scope ? label : undefined),
            })}
            empty={<p className="text-sm">No changes yet.</p>}
          />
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
