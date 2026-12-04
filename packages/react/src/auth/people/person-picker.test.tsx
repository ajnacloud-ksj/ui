import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { type PeopleApi, PeopleError } from "./people-api";
import type { Person } from "./people-contract";
import { PersonPicker } from "./person-picker";

const ANA: Person = { sub: "sub-ana", display_name: "Ana" };
const BEN: Person = {
  sub: "sub-ben",
  display_name: "Ben",
  email: "ben@example.test",
};

function fakeApi(...answers: (Person[] | Error)[]): PeopleApi {
  const people = vi.fn(async () => {
    const next = answers.length > 1 ? answers.shift() : answers[0];
    if (next instanceof Error) throw next;
    return next as Person[];
  });
  return { people };
}

async function show(
  api: PeopleApi,
  props: Partial<Parameters<typeof PersonPicker>[0]> = {},
) {
  const onChange = vi.fn();
  render(
    <PersonPicker
      api={api}
      value={null}
      onChange={onChange}
      label="Assigned to"
      {...props}
    />,
  );
  await waitFor(() =>
    expect(screen.queryByTestId("person-picker-loading")).toBeNull(),
  );
  return onChange;
}

const select = () => screen.getByTestId("person-picker") as HTMLSelectElement;
const optionTexts = () =>
  Array.from(select().options).map((o) => o.textContent);

describe("PersonPicker", () => {
  it("shows each person's name (and email when given) and gives back only the sub", async () => {
    const onChange = await show(fakeApi([ANA, BEN]));
    expect(optionTexts()).toEqual([
      "Choose a person",
      "Ana",
      "Ben (ben@example.test)",
    ]);
    await userEvent.selectOptions(select(), "sub-ben");
    expect(onChange).toHaveBeenCalledWith("sub-ben");
  });

  it("labels an invitee who has not signed in yet, and still gives back the sub", async () => {
    const ann: Person = {
      sub: "sub-ann",
      display_name: "ann.lee",
      pending: true,
    };
    const annForAdmin: Person = {
      ...ann,
      sub: "sub-ann2",
      email: "ann.lee@example.test",
    };
    const onChange = await show(fakeApi([ANA, ann, annForAdmin]));
    expect(optionTexts()).toEqual([
      "Choose a person",
      "Ana",
      "ann.lee · invited",
      "ann.lee (ann.lee@example.test) · invited",
    ]);
    await userEvent.selectOptions(select(), "sub-ann");
    expect(onChange).toHaveBeenCalledWith("sub-ann");
  });

  it("shows the chosen sub as its person", async () => {
    await show(fakeApi([ANA, BEN]), { value: "sub-ana" });
    expect(select().value).toBe("sub-ana");
    expect(screen.queryByTestId("person-picker-gone")).toBeNull();
  });

  it("offers the none choice only when the host names it, and gives back null", async () => {
    const onChange = await show(fakeApi([ANA]), {
      value: "sub-ana",
      noneLabel: "Anyone",
    });
    expect(optionTexts()).toEqual(["Anyone", "Ana"]);
    await userEvent.selectOptions(select(), "");
    expect(onChange).toHaveBeenCalledWith(null);
  });

  it("says when the chosen person is no longer listed, never showing another", async () => {
    await show(fakeApi([ANA]), { value: "sub-gone" });
    expect(screen.getByTestId("person-picker-gone").textContent).toContain(
      "no longer an active member",
    );
    expect(select().value).toBe("");
  });

  it("names the empty list", async () => {
    await show(fakeApi([]));
    expect(screen.getByTestId("person-picker-empty").textContent).toContain(
      "no active members",
    );
    expect(screen.queryByTestId("person-picker")).toBeNull();
  });

  it("keeps the none choice with an empty list, and names it", async () => {
    await show(fakeApi([]), { noneLabel: "Unassigned" });
    expect(optionTexts()).toEqual(["Unassigned"]);
    expect(screen.getByTestId("person-picker-empty")).not.toBeNull();
  });

  it("names 503 people_unavailable as its own state, and tries again on request", async () => {
    const api = fakeApi(new PeopleError("people_unavailable", 503), [ANA]);
    await show(api);
    expect(
      screen.getByTestId("person-picker-unavailable").textContent,
    ).toContain("not available now");
    await userEvent.click(screen.getByTestId("person-picker-retry"));
    await waitFor(() =>
      expect(screen.queryByTestId("person-picker")).not.toBeNull(),
    );
    expect(api.people).toHaveBeenCalledTimes(2);
  });

  it("shows any other refusal as an error", async () => {
    await show(fakeApi(new PeopleError("forbidden", 403)));
    expect(screen.getByTestId("person-picker-error").textContent).toContain(
      "permission",
    );
  });
});
