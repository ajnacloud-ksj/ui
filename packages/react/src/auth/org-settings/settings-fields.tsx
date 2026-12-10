import { type ChangeEvent, useId } from "react";

import { Badge } from "@/components/badge";
import { Button } from "@/components/button";
import { CopyButton } from "@/components/copy-button";
import { Field, FieldDescription, FieldLabel } from "@/components/field";
import { Input } from "@/components/input";
import { Switch } from "@/components/switch";

import {
  LOGO_MAX_BYTES,
  LOGO_TYPES,
  type OrgSettings,
  type SettingField,
  type SettingSource,
  type WritableField,
} from "./settings-contract";
import type { FieldProblem, SettingsDraft } from "./settings-rules";

const SOURCE_LABEL: Record<SettingSource, string> = {
  org: "Organisation's own value",
  onboarding: "From onboarding",
  default: "Default",
};

/** Each setting's name on the screen, also in the save bar ("1 change not saved: …"). */
export const FIELD_LABEL: Record<WritableField, string> = {
  display_name: "Name of the organisation",
  primary_color: "Primary colour",
  logo_url: "Logo",
  require_authenticator: "Every member must use an authenticator",
};

const CARD =
  "flex flex-col gap-5 rounded-ajna-lg border border-ajna-border bg-ajna-card p-5";

function SourceBadge({
  settings,
  field,
}: {
  settings: OrgSettings;
  field: SettingField;
}) {
  return (
    <Badge variant="outline" data-testid={`org-settings-source-${field}`}>
      {SOURCE_LABEL[settings.source[field]]}
    </Badge>
  );
}

function problemOf(problems: readonly FieldProblem[], field: SettingField) {
  return problems.find((p) => p.field === field)?.message;
}

export interface SettingsFieldsProps {
  settings: OrgSettings;
  draft: SettingsDraft;
  problems: readonly FieldProblem[];
  /** False: the values are shown read-only. */
  editable: boolean;
  onDraft: (draft: SettingsDraft) => void;
  /** Clears the org's own value of a field (back to onboarding or default), after a confirmation. */
  onClear: (field: "primary_color" | "logo_url") => void;
  onLogo: (file: File) => void;
}

/** The org's name, colour, logo, door and security option, each with the source of its value. */
export function SettingsFields({
  settings,
  draft,
  problems,
  editable,
  onDraft,
  onClear,
  onLogo,
}: SettingsFieldsProps) {
  const id = useId();
  // Only fields with a default to go back to: the colour and the logo. The name has none that
  // means anything, and the authenticator rule is a boolean the contract cannot clear ("").
  // A row of its own: a vertical Field stretches each direct child to the full width.
  const clearButton = (field: "primary_color" | "logo_url") =>
    editable && settings.source[field] === "org" ? (
      <div className="flex">
        <Button
          size="sm"
          variant="ghost"
          className="text-ajna-primary"
          onClick={() => onClear(field)}
          data-testid={`org-settings-clear-${field}`}
        >
          Use the default
        </Button>
      </div>
    ) : null;
  const pickLogo = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) onLogo(file);
  };
  return (
    <div className="grid items-start gap-5 [grid-template-columns:repeat(auto-fit,minmax(min(100%,20rem),1fr))]">
      <section aria-labelledby={`${id}-look`} className={CARD}>
        <h2 id={`${id}-look`} className="m-0 text-base font-semibold">
          Name and look
        </h2>
        <Field>
          <FieldLabel className="font-semibold" htmlFor={`${id}-name`}>
            {FIELD_LABEL.display_name}{" "}
            <SourceBadge settings={settings} field="display_name" />
          </FieldLabel>
          <Input
            id={`${id}-name`}
            value={draft.display_name}
            readOnly={!editable}
            onChange={(e) =>
              onDraft({ ...draft, display_name: e.target.value })
            }
            data-testid="org-settings-name"
          />
          {problemOf(problems, "display_name") && (
            <FieldDescription className="text-ajna-destructive-text">
              {problemOf(problems, "display_name")}
            </FieldDescription>
          )}
        </Field>
        <Field>
          <FieldLabel className="font-semibold" htmlFor={`${id}-color`}>
            {FIELD_LABEL.primary_color}{" "}
            <SourceBadge settings={settings} field="primary_color" />
          </FieldLabel>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="color"
              aria-label="Pick the primary colour"
              className="h-10 w-10 cursor-pointer rounded-ajna-md border border-ajna-border bg-transparent p-0.5"
              value={
                /^#[0-9a-f]{6}$/i.test(draft.primary_color)
                  ? draft.primary_color
                  : "#000000"
              }
              disabled={!editable}
              onChange={(e) =>
                onDraft({ ...draft, primary_color: e.target.value })
              }
            />
            <Input
              id={`${id}-color`}
              className="w-32"
              value={draft.primary_color}
              readOnly={!editable}
              onChange={(e) =>
                onDraft({ ...draft, primary_color: e.target.value })
              }
              data-testid="org-settings-color"
            />
            {clearButton("primary_color")}
          </div>
          {problemOf(problems, "primary_color") && (
            <FieldDescription className="text-ajna-destructive-text">
              {problemOf(problems, "primary_color")}
            </FieldDescription>
          )}
        </Field>
        <Field>
          <FieldLabel
            className="font-semibold"
            htmlFor={editable ? `${id}-logo` : undefined}
          >
            {FIELD_LABEL.logo_url}{" "}
            <SourceBadge settings={settings} field="logo_url" />
          </FieldLabel>
          <div className="flex flex-wrap items-center gap-4">
            {settings.values.logo_url ? (
              <img
                src={settings.values.logo_url}
                alt="The organisation's logo"
                className="h-16 w-16 rounded-ajna-lg border border-ajna-border object-contain"
                data-testid="org-settings-logo"
              />
            ) : (
              <p
                className="m-0 flex h-16 w-16 items-center justify-center rounded-ajna-lg border border-ajna-border bg-ajna-muted text-center text-xs text-ajna-muted-foreground"
                data-testid="org-settings-no-logo"
              >
                No logo.
              </p>
            )}
            <div className="flex min-w-0 flex-[1_1_12rem] flex-col items-start gap-1.5">
              {editable && (
                <label
                  htmlFor={`${id}-logo`}
                  className="inline-flex h-10 cursor-pointer items-center rounded-ajna-md border border-ajna-border bg-ajna-card px-4 text-sm font-semibold focus-within:ring-2 focus-within:ring-ajna-ring"
                >
                  Upload a logo
                  <input
                    id={`${id}-logo`}
                    type="file"
                    className="sr-only"
                    accept={LOGO_TYPES.join(",")}
                    onChange={pickLogo}
                    data-testid="org-settings-logo-file"
                  />
                </label>
              )}
              <FieldDescription>
                {`PNG, JPEG or WebP, at most ${LOGO_MAX_BYTES / 1024} KB. An SVG image is never accepted. The logo saves when it uploads.`}
              </FieldDescription>
              {clearButton("logo_url")}
            </div>
          </div>
        </Field>
      </section>
      <section aria-labelledby={`${id}-signin`} className={CARD}>
        <h2 id={`${id}-signin`} className="m-0 text-base font-semibold">
          Sign-in
        </h2>
        <Field>
          <FieldLabel className="font-semibold" htmlFor={`${id}-door`}>
            The organisation's sign-in address
          </FieldLabel>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              id={`${id}-door`}
              className="min-w-0 flex-[1_1_12rem]"
              value={settings.values.door_host}
              readOnly
              data-testid="org-settings-door"
            />
            <CopyButton
              variant="outline"
              value={`https://${settings.values.door_host}`}
              aria-label="Copy the sign-in address"
            >
              Copy
            </CopyButton>
          </div>
          <FieldDescription>
            Members sign in at this address. It cannot change.
          </FieldDescription>
        </Field>
        <Field className="border-t border-ajna-border pt-4">
          <div className="flex items-start gap-3">
            <Switch
              id={`${id}-mfa`}
              checked={draft.require_authenticator}
              disabled={!editable}
              onCheckedChange={(checked) =>
                onDraft({ ...draft, require_authenticator: checked })
              }
              data-testid="org-settings-require-authenticator"
            />
            <FieldLabel className="font-semibold" htmlFor={`${id}-mfa`}>
              {FIELD_LABEL.require_authenticator}{" "}
              <SourceBadge settings={settings} field="require_authenticator" />
            </FieldLabel>
          </div>
          <FieldDescription>
            A member without one gets a code at their verified email at the next
            sign-in, and then adds an authenticator. A member without a verified
            email must ask an admin.
          </FieldDescription>
        </Field>
      </section>
    </div>
  );
}
