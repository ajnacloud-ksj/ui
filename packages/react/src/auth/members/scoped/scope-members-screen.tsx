import {
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

import { type ActivityItem, ActivityLog } from "@/components/activity-log";
import { Banner } from "@/components/banner";
import { Button } from "@/components/button";
import {
  Drawer,
  DrawerContent,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from "@/components/drawer";
import { PageHeader } from "@/components/page-header";
import { SearchInput } from "@/components/search-input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/tabs";

import { ConfirmDialog, type ConfirmRequest } from "./confirm-dialog";
import { EditRolesDialog } from "./edit-roles-dialog";
import { listsActions } from "./role-actions";
import { heldRoles, roleLabel } from "./role-sets";
import { RolesTab } from "./roles-tab";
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
import { MEMBER_COLUMNS, ScopeMemberRow } from "./scope-member-row";
import {
  can,
  checkScope,
  ScopeContractError,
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

/** What the page says around the list. ScopedMembers sets it from the place; a host that
 *  places the screen itself gets "Members of <label>" and the plain words. */
export interface MembersPage {
  title: string;
  description?: ReactNode;
  /** The host's trail, e.g. Apps / Plant Manager / Members. */
  breadcrumb?: ReactNode;
  /** The host's picture of the app (decoration). */
  media?: ReactNode;
  /** The role column's heading, e.g. "Organisation role" or "Role in Plant Manager". */
  roleColumn: string;
  /** The invite button's words, e.g. "Invite a person" or "Invite to Plant Manager". */
  inviteLabel: string;
  /** The App filter of the org page: the first option is "no app" (the org's own list). */
  appFilter?: AppFilter;
  /** One line under the list: what the list shows. */
  footnote?: ReactNode;
}

export interface AppFilter {
  value: string;
  options: readonly { value: string; label: string }[];
  onChange: (value: string) => void;
}

export interface ScopeMembersScreenProps {
  /** The page's words; see MembersPage. */
  page?: MembersPage;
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
  /** The host's way to sign in again and come back to this page: the button of a change the
   *  server refused for an old sign-in (403 reauth). Without it, the notice has no button. */
  onSignInAgain?: () => void;
}

type Tab = "members" | "roles" | "activity";

/** The audit panel's own state: a failed audit read never fails the Members screen. */
type AuditState =
  | { state: "none" }
  | { state: "idle" }
  | { state: "loading" }
  | {
      state: "ready";
      page: AuditPage;
      /** The read of the next page: running, or failed (the button tries again). */
      older?: "loading" | "failed";
    }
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
  "roles.define",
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

/**
 * Whether this load already knows that the caller may read the list, before its own /me
 * answers: the host's answer for this scope, or the host's org answer (an org admin reads
 * every app's list through the org). Only then do the lists start beside /me. Otherwise /me
 * comes first: a caller who may not read the list never causes a list read.
 */
function listReadableAtStart(
  scope: ScopeId,
  orgScope: ScopeId | undefined,
  known: readonly KnownAnswer[] | undefined,
  after: "load" | "fresh" | { me: Me; viaOrg: boolean },
): boolean {
  if (typeof after === "object") return can(after.me, "members.read");
  const readable = (s: ScopeId | undefined) => {
    const given = s ? known?.find((m) => m.scope === s) : undefined;
    return (
      given !== undefined && !("refused" in given) && can(given, "members.read")
    );
  };
  // After a change in this scope its own answer is read again, so only the org's can say.
  return (after === "load" && readable(scope)) || readable(orgScope);
}

/** Both lists, started together; a failure is kept (not thrown) until the caller's answer
 *  says the list is theirs to see. */
function readLists(api: ScopeMembersApi, scope: ScopeId) {
  return Promise.allSettled([api.members(scope), api.roles(scope)]);
}

/** ``kept``: the caller's answer is unchanged (after an invite), so only the lists are read. */
async function loadScope(
  api: ScopeMembersApi,
  scope: ScopeId,
  orgScope: ScopeId | undefined,
  known: readonly KnownAnswer[] | undefined,
  after: "load" | "fresh" | { me: Me; viaOrg: boolean },
) {
  // Started before /me answers, when the list is known to be readable (see above).
  const early = listReadableAtStart(scope, orgScope, known, after)
    ? readLists(api, scope)
    : null;
  const { me, viaOrg } =
    typeof after === "object"
      ? after
      : await readMe(api, scope, orgScope, known, after === "fresh");
  const readMembers = can(me, "members.read");
  // The audit is not read here: the Activity tab reads it when it opens (the list never
  // waits for it). The caller's own answer decides whether the lists are shown.
  let members: Membership[] | null = null;
  let roles: RoleDefinition[] | null = null;
  if (readMembers) {
    const [m, r] = await (early ?? readLists(api, scope));
    if (m.status === "rejected") throw m.reason;
    if (r.status === "rejected") throw r.reason;
    members = m.value;
    roles = r.value;
  }
  const audit: AuditState = can(me, "audit.read")
    ? { state: "idle" }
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
/** The org page's place chip says "Organisation" (the board), while the sentences keep the
 *  org's name ("cannot sign in to Acme Nurseries"). An app page's chip keeps the app's name. */
function placeChips(
  items: ActivityItem[],
  scope: ScopeId,
  label: string,
): ActivityItem[] {
  if (checkScope(scope) !== "org") return items;
  return items.map((item) =>
    item.where?.label === label
      ? { ...item, where: { ...item.where, label: "Organisation" } }
      : item,
  );
}

export function ScopeMembersScreen({
  page: givenPage,
  api,
  scope,
  label,
  orgScope,
  knownMe,
  openHref = "/",
  nowSeconds = systemClock,
  onSignInAgain,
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
  const [editing, setEditing] = useState<Membership | null>(null);
  const [accepted, setAccepted] = useState(false);
  /** The open tab, for the scope it was chosen in: another scope starts on Members. */
  const [tabOf, setTabOf] = useState<{
    scope: ScopeId;
    tab: Tab;
  } | null>(null);
  const tab = tabOf?.scope === scope ? tabOf.tab : "members";
  /** The scope whose Activity tab has opened: a reload there reads the audit again. */
  const activityOpenFor = useRef<ScopeId | null>(null);
  const [query, setQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [sheetOpen, setSheetOpen] = useState(false);
  const now = useClock(nowSeconds);
  const page: MembersPage = givenPage ?? {
    title: `Members of ${label}`,
    roleColumn: "Role",
    inviteLabel: "Invite a person",
  };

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
          // The audit is read when the Activity tab opens; once open, a reload reads it again.
          const audit: AuditState =
            data.audit.state === "idle" && activityOpenFor.current === scope
              ? { state: "loading" }
              : data.audit;
          setLoad({ scope, state: "ready", data: { ...data, audit } });
          if (audit.state === "loading")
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

  /** The Activity tab: its first opening reads the audit, once. */
  const openTab = (next: Tab) => {
    setTabOf({ scope, tab: next });
    if (next !== "activity" || activityOpenFor.current === scope) return;
    activityOpenFor.current = scope;
    if (load?.state === "ready" && load.data.audit.state === "idle") {
      setAudit({ state: "loading" });
      void readAudit(api, scope).then(setAudit);
    }
  };

  /** "Show older activity": the audit's next page, added below; a failure says so and the
   *  button stays, to try again. */
  const showOlder = () => {
    if (load?.state !== "ready") return;
    const current = load.data.audit;
    if (current.state !== "ready" || !current.page.next) return;
    setAudit({ ...current, older: "loading" });
    api.audit(scope, current.page.next).then(
      (page) =>
        setAudit({
          state: "ready",
          page: {
            entries: [...current.page.entries, ...page.entries],
            next: page.next,
          },
        }),
      (error: unknown) => {
        logFailure("the older activity read", error);
        setAudit({ ...current, older: "failed" });
      },
    );
  };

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
      action={
        notice.code === "reauth" && onSignInAgain ? (
          <Banner.Action onClick={onSignInAgain}>Sign in again</Banner.Action>
        ) : undefined
      }
    />
  );

  const title = page.title;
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

  const nameOf = (sub: string) => {
    const m = members.find((x) => x.sub === sub);
    return m ? m.name || m.email : undefined;
  };
  const q = query.trim().toLowerCase();
  const shown = members.filter(
    (m) =>
      (!q ||
        m.email.toLowerCase().includes(q) ||
        (m.name ?? "").toLowerCase().includes(q)) &&
      (!roleFilter || heldRoles(m).some((h) => h.role === roleFilter)) &&
      (!statusFilter || m.status === statusFilter),
  );
  const roleNames = [
    ...new Set(members.flatMap((m) => heldRoles(m).map((h) => h.role))),
  ];
  const inApp = checkScope(scope) === "app";
  const showRoles = inApp && listsActions(roles);
  const appChosen =
    page.appFilter !== undefined &&
    page.appFilter.value !== page.appFilter.options[0]?.value;
  const chosenFilters =
    (appChosen ? 1 : 0) + (roleFilter ? 1 : 0) + (statusFilter ? 1 : 0);
  const appSelect = page.appFilter && (
    <label className="flex h-9 items-center gap-2 rounded-ajna-base border border-ajna-border bg-ajna-background pl-3 text-sm">
      <span className="font-semibold">App</span>
      <select
        aria-label="App"
        className="h-full rounded-ajna-base bg-transparent pr-2 text-sm text-ajna-foreground"
        value={page.appFilter.value}
        onChange={(e) => page.appFilter?.onChange(e.target.value)}
      >
        {page.appFilter.options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
  const roleSelect = (
    <select
      aria-label="Role"
      className={FILTER_SELECT}
      value={roleFilter}
      onChange={(e) => setRoleFilter(e.target.value)}
    >
      <option value="">Role: any</option>
      {roleNames.map((r) => (
        <option key={r} value={r}>
          {`Role: ${roleLabel(roles, r)}`}
        </option>
      ))}
    </select>
  );
  const statusSelect = (
    <select
      aria-label="Status"
      className={FILTER_SELECT}
      value={statusFilter}
      onChange={(e) => setStatusFilter(e.target.value)}
    >
      <option value="">Status: any</option>
      <option value="active">Status: Active</option>
      <option value="invited">Status: Invited</option>
      <option value="suspended">Status: Suspended</option>
    </select>
  );

  return (
    <section className="space-y-4" aria-label="Members">
      <PageHeader
        title={page.title}
        description={page.description}
        breadcrumb={page.breadcrumb}
        media={page.media}
        actions={
          can(me, "members.invite") && (
            <Button
              disabled={!actorRole}
              onClick={() => setInviting(true)}
              data-testid="scope-members-invite"
            >
              {page.inviteLabel}
            </Button>
          )
        }
      />
      {acceptedBanner}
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
      <Tabs value={tab} onValueChange={(next) => openTab(next as Tab)}>
        <TabsList variant="underline" aria-label="Members, roles and activity">
          <TabsTrigger value="members">
            Members{" "}
            <span className="font-normal text-ajna-muted-foreground">
              {shown.length}
            </span>
          </TabsTrigger>
          {showRoles && <TabsTrigger value="roles">Roles</TabsTrigger>}
          {audit.state !== "none" && (
            <TabsTrigger value="activity">Activity</TabsTrigger>
          )}
        </TabsList>
        <TabsContent value="members" className="space-y-3 pt-4">
          <div className="flex flex-wrap items-center gap-2">
            <div className="min-w-0" style={{ flex: "1 1 16rem" }}>
              <SearchInput
                aria-label="Search by name or email"
                placeholder="Search by name or email"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            <div className="hidden items-center gap-2 sm:flex">
              {appSelect}
              {roleSelect}
              {statusSelect}
            </div>
            <Drawer open={sheetOpen} onOpenChange={setSheetOpen}>
              <DrawerTrigger
                render={<Button variant="outline" className="sm:hidden" />}
              >
                {chosenFilters ? `Filters ${chosenFilters}` : "Filters"}
              </DrawerTrigger>
              <DrawerContent>
                <DrawerHeader className="flex flex-row items-center justify-between">
                  <DrawerTitle>Filters</DrawerTitle>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-ajna-link"
                    onClick={() => {
                      setRoleFilter("");
                      setStatusFilter("");
                      if (page.appFilter && appChosen)
                        page.appFilter.onChange(
                          page.appFilter.options[0].value,
                        );
                    }}
                  >
                    Clear
                  </Button>
                </DrawerHeader>
                <div className="space-y-4 px-4">
                  {page.appFilter && (
                    <fieldset className="m-0 space-y-2 border-0 p-0">
                      <legend className="mb-2 text-sm font-semibold">
                        App
                      </legend>
                      {page.appFilter.options.map((o) => (
                        <label
                          key={o.value}
                          className="flex items-center gap-3 rounded-ajna-base border border-ajna-border px-3 py-3 text-sm has-[:checked]:border-ajna-primary has-[:checked]:bg-ajna-info-tint"
                        >
                          <input
                            type="radio"
                            name="members-app"
                            value={o.value}
                            checked={page.appFilter?.value === o.value}
                            onChange={() => page.appFilter?.onChange(o.value)}
                            className="size-4"
                          />
                          {o.label}
                        </label>
                      ))}
                    </fieldset>
                  )}
                  <div className="grid grid-cols-2 gap-2">
                    {roleSelect}
                    {statusSelect}
                  </div>
                </div>
                <DrawerFooter>
                  <Button onClick={() => setSheetOpen(false)}>
                    {`Show ${shown.length} member${shown.length === 1 ? "" : "s"}`}
                  </Button>
                </DrawerFooter>
              </DrawerContent>
            </Drawer>
          </div>
          <div className="overflow-hidden rounded-ajna-base border border-ajna-border bg-ajna-background">
            <div
              aria-hidden="true"
              className={`hidden border-b border-ajna-border bg-ajna-muted px-4 py-2.5 text-xs font-semibold text-ajna-muted-foreground ${MEMBER_COLUMNS}`}
            >
              <span>Person</span>
              <span>{page.roleColumn}</span>
              <span>Status</span>
              <span>Added</span>
              <span />
            </div>
            <ul aria-label="Members" className="m-0 list-none p-0">
              {shown.map((m) => (
                <ScopeMemberRow
                  key={m.sub}
                  api={api}
                  scope={scope}
                  label={label}
                  member={m}
                  me={me}
                  actorBase={actorRole?.base}
                  roles={roles}
                  roleColumn={page.roleColumn}
                  nameOf={nameOf}
                  readOnly={broken.has(m.sub) || !actorRole}
                  now={now}
                  ask={ask}
                  onEditRoles={setEditing}
                />
              ))}
            </ul>
            {shown.length === 0 && (
              <p className="m-0 px-4 py-6 text-sm text-ajna-muted-foreground">
                {members.length === 0
                  ? "No members yet."
                  : "No member matches the search or the filters."}
              </p>
            )}
          </div>
          {page.footnote && (
            <p className="m-0 text-sm text-ajna-muted-foreground">
              {page.footnote}
            </p>
          )}
        </TabsContent>
        {showRoles && (
          <TabsContent
            value="roles"
            className="pt-4"
            data-testid="scope-members-roles"
          >
            <RolesTab
              api={api}
              scope={scope}
              orgScope={orgScope}
              label={label}
              roles={roles}
              me={me}
              viaOrg={viaOrg}
              onChanged={() => reload("members")}
              onSignInAgain={onSignInAgain}
            />
          </TabsContent>
        )}
        {audit.state !== "none" && (
          <TabsContent
            value="activity"
            className="pt-4"
            data-testid="scope-members-audit"
          >
            {(audit.state === "loading" || audit.state === "idle") && (
              <p className="text-sm" role="status">
                Loading the activity…
              </p>
            )}
            {audit.state === "failed" && (
              <div className="space-y-2">
                <p className="text-sm">The activity could not load.</p>
                <Button
                  variant="outline"
                  size="sm"
                  data-testid="scope-members-audit-retry"
                  onClick={retryAudit}
                >
                  Try again
                </Button>
              </div>
            )}
            {audit.state === "ready" && (
              <div className="rounded-ajna-base border border-ajna-border bg-ajna-background px-5 pb-4">
                <ActivityLog
                  label="Activity"
                  dayHeadingLevel={2}
                  items={placeChips(
                    membershipActivity(audit.page.entries, {
                      members,
                      where: (s) => (s === scope ? label : undefined),
                    }),
                    scope,
                    label,
                  )}
                  empty={<p className="py-4 text-sm">No changes yet.</p>}
                  hasMore={Boolean(audit.page.next)}
                  onShowOlder={showOlder}
                  loadingOlder={audit.older === "loading"}
                />
                {audit.older === "failed" && (
                  <p className="m-0 pt-2 text-center text-sm" role="status">
                    Older activity could not load.
                  </p>
                )}
              </div>
            )}
            <p className="m-0 pt-3 text-sm text-ajna-muted-foreground">
              This tab loads when you open it, so the members list never waits
              for it.
            </p>
          </TabsContent>
        )}
      </Tabs>
      {inviting && actorRole && (
        <ScopeInviteDialog
          open
          actorBase={actorRole.base}
          roles={roles}
          scope={scope}
          onOpenChange={setInviting}
          onSubmit={invite}
        />
      )}
      {editing && actorRole && (
        <EditRolesDialog
          key={editing.sub}
          member={editing}
          actorBase={actorRole.base}
          roles={roles}
          onSave={async (input) => {
            try {
              await api.changeRoles(scope, editing.sub, input);
              setNotice(null);
            } catch (error) {
              // The page says it, not the dialog: it may have been saved (check the list), or
              // it needs a new sign-in (the notice has the button).
              if (
                !isSlowAnswer(error) &&
                scopeMembersErrorCode(error) !== "reauth"
              )
                throw error;
              setNotice(changeNotice(error, scopeMembersErrorMessage));
            } finally {
              reload("fresh");
            }
          }}
          onClose={() => setEditing(null)}
        />
      )}
      <ConfirmDialog request={confirming} onClose={() => setConfirming(null)} />
    </section>
  );
}

/** The filter selects: a quiet dashed box until a value is chosen (the boards' chips). */
const FILTER_SELECT =
  "h-9 rounded-ajna-base border border-dashed border-ajna-border bg-ajna-background px-3 text-sm text-ajna-foreground";
