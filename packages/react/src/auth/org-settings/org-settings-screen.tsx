import { useCallback, useEffect, useState } from "react";

import { ActivityLog } from "@/components/activity-log";
import { Banner } from "@/components/banner";
import { Button } from "@/components/button";

import {
  ConfirmDialog,
  type ConfirmRequest,
} from "../members/scoped/confirm-dialog";
import { membershipActivity } from "../members/scoped/scope-activity";
import type { AuditPage, Me, ScopeId } from "../members/scoped/scope-contract";
import { can, checkScope, stepUpFresh } from "../members/scoped/scope-rules";
import { systemClock, useClock } from "../members/scoped/use-clock";
import {
  type OrgSettingsApi,
  OrgSettingsError,
  orgSettingsErrorMessage,
} from "./settings-api";
import type { OrgSettings, SettingChanges } from "./settings-contract";
import { SettingsFields } from "./settings-fields";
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
}

interface Loaded {
  me: Me;
  settings: OrgSettings;
  audit: AuditPage | null;
}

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

async function loadSettings(api: OrgSettingsApi, scope: ScopeId) {
  const me = await api.me(scope);
  if (!can(me, "scope.read") && !can(me, "settings.write"))
    throw new OrgSettingsError("forbidden", 403);
  const [settings, audit] = await Promise.all([
    api.settings(scope),
    can(me, "audit.read") ? api.audit(scope) : null,
  ]);
  return { me, settings, audit };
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
}: OrgSettingsScreenProps) {
  const badScope = orgScopeProblem(scope);
  const [load, setLoad] = useState<Load | null>(null);
  const [draft, setDraft] = useState<SettingsDraft | null>(null);
  const [confirming, setConfirming] = useState<ConfirmRequest | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const now = useClock(nowSeconds);

  const reload = useCallback(() => {
    if (badScope) return;
    loadSettings(api, scope).then(
      (data) => {
        setLoad({ scope, state: "ready", data });
        setDraft(draftOf(data.settings));
      },
      (error: unknown) => setLoad({ scope, state: "failed", error }),
    );
  }, [api, scope, badScope]);
  useEffect(reload, [reload]);

  const title = `Settings: ${label}`;
  if (badScope)
    return <Problem title="This page cannot open" message={badScope} />;
  if (!load || load.scope !== scope) return <p>Loading the settings…</p>;
  // A refusal is shown before the draft is checked: a failed load never sets a draft.
  if (load.state === "failed")
    return (
      <Problem title={title} message={orgSettingsErrorMessage(load.error)} />
    );
  if (!draft) return <p>Loading the settings…</p>;

  const { me, settings, audit } = load.data;
  const stale = unknownSources(settings);
  const fresh = stepUpFresh(me, now);
  const editable = can(me, "settings.write") && fresh && stale.length === 0;
  const problems = draftProblems(draft);
  const changes = changesOf(settings, draft);
  const changed = Object.keys(changes).length > 0;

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
        reload();
      },
    });

  return (
    <section aria-label="Org settings" className="space-y-6">
      <h2 className="text-lg font-semibold">{title}</h2>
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
        <div className="flex gap-2">
          <Button
            disabled={!changed || problems.length > 0}
            onClick={() => ask(changes)}
            data-testid="org-settings-save"
          >
            Save the changes
          </Button>
          <Button
            variant="secondary"
            disabled={!changed}
            onClick={() => setDraft(draftOf(settings))}
          >
            Undo the changes
          </Button>
        </div>
      )}
      {audit && (
        <section aria-label="Audit trail" data-testid="org-settings-audit">
          <h3 className="text-sm font-semibold">Audit trail</h3>
          <ActivityLog
            label="Audit trail entries"
            dayHeadingLevel={4}
            items={membershipActivity(audit.entries, {
              where: (s) => (s === scope ? label : undefined),
            })}
            empty={<p className="text-sm">No changes yet.</p>}
          />
        </section>
      )}
      <ConfirmDialog request={confirming} onClose={() => setConfirming(null)} />
    </section>
  );
}
