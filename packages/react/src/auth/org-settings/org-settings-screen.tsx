import { useCallback, useEffect, useRef, useState } from "react";

import { ActivityLog } from "@/components/activity-log";
import { Banner } from "@/components/banner";
import { Button } from "@/components/button";
import { PageHeader } from "@/components/page-header";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/tabs";

import {
  ConfirmDialog,
  type ConfirmRequest,
} from "../members/scoped/confirm-dialog";
import { membershipActivity } from "../members/scoped/scope-activity";
import type {
  AuditPage,
  KnownAnswer,
  Me,
  ScopeId,
} from "../members/scoped/scope-contract";
import { can, checkScope, stepUpFresh } from "../members/scoped/scope-rules";
import { systemClock, useClock } from "../members/scoped/use-clock";
import {
  type OrgSettingsApi,
  OrgSettingsError,
  orgSettingsErrorMessage,
} from "./settings-api";
import {
  type OrgSettings,
  type SettingChanges,
  WRITABLE_FIELDS,
} from "./settings-contract";
import { FIELD_LABEL, SettingsFields } from "./settings-fields";
import {
  changesOf,
  describeChanges,
  draftOf,
  draftProblems,
  type SettingsDraft,
  unknownSources,
} from "./settings-rules";

export interface OrgSettingsScreenProps {
  api: OrgSettingsApi;
  /** An ORG scope id exactly as `GET /v1/scopes` gave it. */
  scope: ScopeId;
  label: string;
  nowSeconds?: () => number;
  /** The host's way to sign in again and come back to this page. When given, the
   *  step-up banner ("Sign in again to …") shows a "Sign in again" button that calls it.
   *  Without it, the banner has no button. */
  onSignInAgain?: () => void;
  /** The /me answers the host already read in THIS page load (e.g. the portal's org access
   *  gate holds the org's), as for ScopedMembers. The first load uses the answer (or refusal)
   *  for this scope instead of reading /me again; a reload after a change reads /me fresh. Pass
   *  only answers from the current load: never stored, never kept across a navigation or a
   *  sign-in change. Without it the screen reads /me itself. */
  knownMe?: readonly KnownAnswer[];
}

interface Loaded {
  me: Me;
  settings: OrgSettings;
}

/** The Activity tab's read: none until the tab opens; then one read (and the older pages). */
type AuditState =
  | { state: "idle" | "loading" | "failed" }
  | { state: "ready"; page: AuditPage; older?: "loading" | "failed" };

type Load =
  | { scope: ScopeId; state: "failed"; error: unknown }
  | { scope: ScopeId; state: "ready"; data: Loaded };

function orgScopeProblem(scope: ScopeId): string | null {
  try {
    return checkScope(scope) === "org" ? null : "Settings belong to an org.";
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

/** This scope's /me: the host's known answer for it (or its refusal), else one read. */
function meFor(
  api: OrgSettingsApi,
  scope: ScopeId,
  known: readonly KnownAnswer[] | undefined,
): Promise<Me> {
  const given = known?.find((m) => m.scope === scope);
  if (!given) return api.me(scope);
  return "refused" in given
    ? Promise.reject(given.refused)
    : Promise.resolve(given);
}

async function loadSettings(
  api: OrgSettingsApi,
  scope: ScopeId,
  known: readonly KnownAnswer[] | undefined,
) {
  const me = await meFor(api, scope, known);
  if (!can(me, "scope.read") && !can(me, "settings.write"))
    throw new OrgSettingsError("forbidden", 403);
  // The activity is not read here: its tab reads it when it opens.
  const settings = await api.settings(scope);
  return { me, settings };
}

/** This page's activity: the settings changes only, without a place chip (one place). */
function settingsActivity(
  entries: AuditPage["entries"],
  scope: ScopeId,
  label: string,
) {
  return membershipActivity(
    entries.filter((e) => e.action.startsWith("settings.")),
    { where: (s) => (s === scope ? label : undefined) },
  ).map((item) => ({ ...item, where: undefined }));
}

function Problem({ title, message }: { title: string; message: string }) {
  return (
    <Banner
      variant="destructive"
      data-testid="org-settings-error"
      title={title}
      description={message}
    />
  );
}

/**
 * ONE Org settings screen for an org admin: name, colour, logo, the door (read-only) and the
 * security option, each with its source. `settings.write` shows the changes; each change is
 * confirmed, needs step-up, and is audited by the server.
 */
export function OrgSettingsScreen({
  api,
  scope,
  label,
  nowSeconds = systemClock,
  onSignInAgain,
  knownMe,
}: OrgSettingsScreenProps) {
  const badScope = orgScopeProblem(scope);
  const [load, setLoad] = useState<Load | null>(null);
  const [draft, setDraft] = useState<SettingsDraft | null>(null);
  const [confirming, setConfirming] = useState<ConfirmRequest | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [tabOf, setTabOf] = useState<{ scope: ScopeId; tab: string } | null>(
    null,
  );
  const [auditOf, setAuditOf] = useState<{
    scope: ScopeId;
    audit: AuditState;
  } | null>(null);
  const auditOpenFor = useRef<ScopeId | null>(null);
  const now = useClock(nowSeconds);
  const tab = tabOf?.scope === scope ? tabOf.tab : "settings";
  const audit: AuditState =
    auditOf?.scope === scope ? auditOf.audit : { state: "idle" };
  const setAudit = useCallback(
    (next: AuditState) => setAuditOf({ scope, audit: next }),
    [scope],
  );

  const readAudit = useCallback(() => {
    setAudit({ state: "loading" });
    api.audit(scope).then(
      (page) => setAudit({ state: "ready", page }),
      () => setAudit({ state: "failed" }),
    );
  }, [api, scope, setAudit]);

  /** The Activity tab reads the activity the first time it opens in this scope. */
  const openTab = (next: string) => {
    setTabOf({ scope, tab: next });
    if (next !== "activity" || auditOpenFor.current === scope) return;
    auditOpenFor.current = scope;
    readAudit();
  };

  const showOlder = () => {
    if (audit.state !== "ready" || !audit.page.next) return;
    const current = audit;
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
      () => setAudit({ ...current, older: "failed" }),
    );
  };

  // The host's answers as they were when the screen opened: a later knownMe does not re-run
  // the load, and a reload after a change reads /me fresh.
  const knownAtStart = useRef(knownMe);
  const reload = useCallback(
    (after: "load" | "fresh") => {
      if (badScope) return;
      loadSettings(
        api,
        scope,
        after === "load" ? knownAtStart.current : undefined,
      ).then(
        (data) => {
          setLoad({ scope, state: "ready", data });
          setDraft(draftOf(data.settings));
        },
        (error: unknown) => setLoad({ scope, state: "failed", error }),
      );
    },
    [api, scope, badScope],
  );
  useEffect(() => reload("load"), [reload]);

  const title = `Settings of ${label}`;
  if (badScope)
    return <Problem title="This page cannot open" message={badScope} />;
  if (!load || load.scope !== scope) return <p>Loading the settings…</p>;
  // A refusal is shown before the draft is checked: a failed load never sets a draft.
  if (load.state === "failed")
    return (
      <Problem title={title} message={orgSettingsErrorMessage(load.error)} />
    );
  if (!draft) return <p>Loading the settings…</p>;

  const { me, settings } = load.data;
  const stale = unknownSources(settings);
  const fresh = stepUpFresh(me, now);
  const editable = can(me, "settings.write") && fresh && stale.length === 0;
  const problems = draftProblems(draft);
  const changes = changesOf(settings, draft);
  const changedFields = WRITABLE_FIELDS.filter((f) => f in changes);
  const changed = changedFields.length > 0;
  const unsaved = changed
    ? `${changedFields.length} ${changedFields.length === 1 ? "change" : "changes"} not saved: ${changedFields.map((f) => FIELD_LABEL[f]).join(", ")}.`
    : "No change to save.";

  /** Confirm, then save with the current version; a refusal is its own notice. */
  const ask = (next: SettingChanges, action?: () => Promise<unknown>) =>
    setConfirming({
      title: "Change the org settings",
      description: describeChanges(next),
      confirmText: "Save",
      run: async () => {
        try {
          // A logo upload saves itself; every other change is one save.
          await (action ? action() : api.save(scope, next, settings.version));
          setNotice(null);
        } catch (failure) {
          setNotice(orgSettingsErrorMessage(failure));
        }
        reload("fresh");
      },
    });

  return (
    <section aria-label="Org settings" className="space-y-5">
      <PageHeader
        title={title}
        description="The organisation's name and look, and how its members sign in. A change needs the settings permission and a sign-in from the last hour."
      />
      {stale.length > 0 && (
        <Banner
          variant="destructive"
          data-testid="org-settings-unknown-source"
          title={`The platform did not say where these values come from: ${stale.join(", ")}. No change is offered.`}
        />
      )}
      {can(me, "settings.write") && !fresh && (
        <Banner
          variant="warning"
          data-testid="org-settings-reauth"
          title={orgSettingsErrorMessage(new OrgSettingsError("reauth"))}
          action={
            onSignInAgain ? (
              <Banner.Action onClick={onSignInAgain}>
                Sign in again
              </Banner.Action>
            ) : undefined
          }
        />
      )}
      {notice && (
        <Banner
          variant="destructive"
          data-testid="org-settings-notice"
          title={notice}
        />
      )}
      <Tabs value={tab} onValueChange={openTab}>
        <TabsList variant="underline" aria-label="Settings and activity">
          <TabsTrigger value="settings">Settings</TabsTrigger>
          {can(me, "audit.read") && (
            <TabsTrigger value="activity">Activity</TabsTrigger>
          )}
        </TabsList>
        <TabsContent value="settings" className="space-y-5 pt-4">
          <SettingsFields
            settings={settings}
            draft={draft}
            problems={problems}
            editable={editable}
            onDraft={setDraft}
            onClear={(field) => ask({ [field]: "" })}
            onLogo={(file) =>
              ask({ logo_url: file.name }, () => api.uploadLogo(scope, file))
            }
          />
          {editable && (
            <section
              aria-label="Changes"
              className="flex flex-wrap items-center justify-end gap-3 rounded-ajna-lg border border-ajna-border bg-ajna-card px-5 py-4"
            >
              <p className="m-0 min-w-0 flex-[1_1_15rem] text-sm text-ajna-muted-foreground">
                {unsaved}
              </p>
              <Button
                variant="outline"
                disabled={!changed}
                onClick={() => setDraft(draftOf(settings))}
              >
                Discard
              </Button>
              <Button
                disabled={!changed || problems.length > 0}
                onClick={() => ask(changes)}
                data-testid="org-settings-save"
              >
                Save the changes
              </Button>
            </section>
          )}
        </TabsContent>
        {can(me, "audit.read") && (
          <TabsContent
            value="activity"
            className="pt-4"
            data-testid="org-settings-audit"
          >
            {(audit.state === "idle" || audit.state === "loading") && (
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
                  data-testid="org-settings-audit-retry"
                  onClick={readAudit}
                >
                  Try again
                </Button>
              </div>
            )}
            {audit.state === "ready" && (
              <div className="rounded-ajna-lg border border-ajna-border bg-ajna-card px-5 pb-4">
                <ActivityLog
                  label="Activity"
                  dayHeadingLevel={2}
                  items={settingsActivity(audit.page.entries, scope, label)}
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
          </TabsContent>
        )}
      </Tabs>
      <ConfirmDialog request={confirming} onClose={() => setConfirming(null)} />
    </section>
  );
}
