import { type ChangeEvent, useId } from "react";

import { Badge } from "@/components/badge";
import { Button } from "@/components/button";
import { CopyButton } from "@/components/copy-button";
import { Field, FieldDescription, FieldLabel } from "@/components/field";
import { Input } from "@/components/input";
import { Switch } from "@/components/switch";

import {
  LOGO_TYPES,
  type OrgSettings,
  type SettingField,
  type SettingSource,
} from "./settings-contract";
import type { FieldProblem, SettingsDraft } from "./settings-rules";

const SOURCE_LABEL: Record<SettingSource, string> = {
  org: "Org value",
  onboarding: "Onboarding value",
  default: "Default",
};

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
  onClear: (field: "display_name" | "primary_color" | "logo_url") => void;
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
  const clearButton = (field: "display_name" | "primary_color" | "logo_url") =>
    editable && settings.source[field] === "org" ? (
      <Button
        size="sm"
        variant="ghost"
        onClick={() => onClear(field)}
        data-testid={`org-settings-clear-${field}`}
      >
        Use the default
      </Button>
    ) : null;
  const pickLogo = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) onLogo(file);
  };
  return (
    <div className="space-y-6">
      <Field>
        <FieldLabel htmlFor={`${id}-name`}>
          Org name <SourceBadge settings={settings} field="display_name" />
        </FieldLabel>
        <Input
          id={`${id}-name`}
          value={draft.display_name}
          readOnly={!editable}
          onChange={(e) => onDraft({ ...draft, display_name: e.target.value })}
          data-testid="org-settings-name"
        />
        {problemOf(problems, "display_name") && (
          <FieldDescription className="text-ajna-destructive-text">
            {problemOf(problems, "display_name")}
          </FieldDescription>
        )}
        {clearButton("display_name")}
      </Field>
      <Field>
        <FieldLabel htmlFor={`${id}-color`}>
          Primary colour{" "}
          <SourceBadge settings={settings} field="primary_color" />
        </FieldLabel>
        <div className="flex items-center gap-2">
          <input
            type="color"
            aria-label="Pick the primary colour"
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
            value={draft.primary_color}
            readOnly={!editable}
            onChange={(e) =>
              onDraft({ ...draft, primary_color: e.target.value })
            }
            data-testid="org-settings-color"
          />
        </div>
        {problemOf(problems, "primary_color") && (
          <FieldDescription className="text-ajna-destructive-text">
            {problemOf(problems, "primary_color")}
          </FieldDescription>
        )}
        {clearButton("primary_color")}
      </Field>
      <Field>
        <FieldLabel htmlFor={`${id}-logo`}>
          Logo <SourceBadge settings={settings} field="logo_url" />
        </FieldLabel>
        {settings.values.logo_url ? (
          <img
            src={settings.values.logo_url}
            alt="The org logo"
            className="h-12 w-auto"
            data-testid="org-settings-logo"
          />
        ) : (
          <p className="text-sm" data-testid="org-settings-no-logo">
            No logo.
          </p>
        )}
        {editable && (
          <input
            id={`${id}-logo`}
            type="file"
            accept={LOGO_TYPES.join(",")}
            onChange={pickLogo}
            data-testid="org-settings-logo-file"
          />
        )}
        {clearButton("logo_url")}
      </Field>
      <Field>
        <FieldLabel htmlFor={`${id}-door`}>The org door</FieldLabel>
        <div className="flex items-center gap-2">
          <code
            id={`${id}-door`}
            className="text-sm"
            data-testid="org-settings-door"
          >
            {settings.values.door_host}
          </code>
          <CopyButton
            value={`https://${settings.values.door_host}`}
            aria-label="Copy the door address"
          />
        </div>
        <FieldDescription>
          Members sign in at this address. It cannot change.
        </FieldDescription>
      </Field>
      <Field>
        <div className="flex items-center gap-3">
          <Switch
            id={`${id}-mfa`}
            checked={draft.require_authenticator}
            disabled={!editable}
            onCheckedChange={(checked) =>
              onDraft({ ...draft, require_authenticator: checked })
            }
            data-testid="org-settings-require-authenticator"
          />
          <FieldLabel htmlFor={`${id}-mfa`}>
            Every member must use an authenticator{" "}
            <SourceBadge settings={settings} field="require_authenticator" />
          </FieldLabel>
        </div>
        <FieldDescription>
          A member without one gets a code at their verified email at the next
          sign-in, and then adds an authenticator. A member without a verified
          email must ask an admin.
        </FieldDescription>
      </Field>
    </div>
  );
}
