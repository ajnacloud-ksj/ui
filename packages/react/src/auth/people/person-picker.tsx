import { useCallback, useEffect, useId, useState } from "react";

import { Banner } from "@/components/banner";
import { Field, FieldLabel } from "@/components/field";

import { nativeSelect } from "../members/scoped/scope-invite-dialog";
import { type PeopleApi, PeopleError, peopleErrorMessage } from "./people-api";
import type { Person } from "./people-contract";

export interface PersonPickerProps {
  api: PeopleApi;
  /** The chosen person's `sub` (never a name), or null for none. */
  value: string | null;
  /** Called with the chosen `sub`, or null when `noneLabel` is chosen. */
  onChange: (sub: string | null) => void;
  label: string;
  /**
   * The text of the "no person" choice (for example "Anyone" for a filter, "Unassigned" for an
   * assignment). Without it, a person must be chosen and there is no such choice.
   */
  noneLabel?: string;
  disabled?: boolean;
  /** A prefix for the test ids (default "person-picker"). */
  testId?: string;
}

type Load =
  | { state: "loading" }
  | { state: "failed"; error: unknown }
  | { state: "ready"; people: Person[] };

const NONE = "";

/**
 * A person's choice text: the name, the email when the list gives it (members.read), and
 * "invited" for an invitee who has not signed in yet (`pending`).
 */
export function personText(person: Person): string {
  const name = person.email
    ? `${person.display_name} (${person.email})`
    : person.display_name;
  return person.pending ? `${name} · invited` : name;
}

/**
 * ONE person picker for every app: the app's active members from `GET /v1/people`. It shows
 * each person's name and gives back only the `sub`. An unavailable list, an empty list and a
 * chosen person who is no longer listed are each their own visible state, never a guess.
 */
export function PersonPicker({
  api,
  value,
  onChange,
  label,
  noneLabel,
  disabled = false,
  testId = "person-picker",
}: PersonPickerProps) {
  const id = useId();
  const [load, setLoad] = useState<Load>({ state: "loading" });

  const fetchPeople = useCallback(() => {
    let live = true;
    api.people().then(
      (people) => live && setLoad({ state: "ready", people }),
      (error: unknown) => live && setLoad({ state: "failed", error }),
    );
    return () => {
      live = false;
    };
  }, [api]);
  useEffect(fetchPeople, [fetchPeople]);
  const retry = () => {
    setLoad({ state: "loading" });
    fetchPeople();
  };

  if (load.state === "loading")
    return (
      <p className="text-sm" data-testid={`${testId}-loading`}>
        Loading people…
      </p>
    );
  if (load.state === "failed") {
    const unavailable =
      load.error instanceof PeopleError &&
      load.error.code === "people_unavailable";
    return (
      <Banner
        variant={unavailable ? "warning" : "destructive"}
        size="sm"
        data-testid={unavailable ? `${testId}-unavailable` : `${testId}-error`}
        title={peopleErrorMessage(load.error)}
        action={
          <Banner.Action onClick={retry} data-testid={`${testId}-retry`}>
            Try again
          </Banner.Action>
        }
      />
    );
  }

  const { people } = load;
  const known = value === null || people.some((p) => p.sub === value);
  if (people.length === 0 && noneLabel === undefined)
    return (
      <p className="text-sm" data-testid={`${testId}-empty`}>
        There are no active members to choose from.
      </p>
    );
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <select
        id={id}
        className={nativeSelect}
        disabled={disabled}
        value={known && value !== null ? value : NONE}
        onChange={(e) =>
          onChange(e.target.value === NONE ? null : e.target.value)
        }
        data-testid={testId}
      >
        {noneLabel !== undefined ? (
          <option value={NONE}>{noneLabel}</option>
        ) : (
          <option value={NONE} disabled>
            Choose a person
          </option>
        )}
        {people.map((p) => (
          <option key={p.sub} value={p.sub}>
            {personText(p)}
          </option>
        ))}
      </select>
      {people.length === 0 && (
        <p className="text-sm" data-testid={`${testId}-empty`}>
          There are no active members to choose from.
        </p>
      )}
      {!known && (
        <Banner
          variant="warning"
          size="sm"
          data-testid={`${testId}-gone`}
          title="The chosen person is no longer an active member here. Choose another person."
        />
      )}
    </Field>
  );
}
