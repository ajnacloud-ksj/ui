import { render, screen } from "@testing-library/react";
import { createRef } from "react";
import { expect, it } from "vitest";

import { EmptyResult } from ".";

it("says what is empty and what to do, at the heading level the host gives", () => {
  render(
    <EmptyResult
      icon={<svg data-testid="art" />}
      headingLevel={2}
      title="You are not a member of any app yet"
      description="To work in an app, add yourself to it on the Apps page."
      action={<a href="/org/apps">Go to Apps</a>}
    />,
  );
  expect(screen.getByRole("heading", { level: 2 }).textContent).toBe(
    "You are not a member of any app yet",
  );
  expect(
    screen.getByText("To work in an app, add yourself to it on the Apps page."),
  ).toBeTruthy();
  expect(
    screen.getByRole("link", { name: "Go to Apps" }).getAttribute("href"),
  ).toBe("/org/apps");
});

it("keeps the artwork out of the accessible text", () => {
  render(
    <EmptyResult
      icon={<svg data-testid="art" />}
      headingLevel={3}
      title="No activity in the last 30 days"
    />,
  );
  expect(
    screen.getByTestId("art").closest("[aria-hidden='true']"),
  ).toBeTruthy();
  expect(screen.getByRole("heading", { level: 3 })).toBeTruthy();
});

it("renders no description or action when none is given", () => {
  const ref = createRef<HTMLDivElement>();
  render(
    <EmptyResult
      ref={ref}
      icon={<svg />}
      headingLevel={2}
      title="No members match"
    />,
  );
  expect(screen.queryByRole("link")).toBeNull();
  expect(screen.queryByRole("button")).toBeNull();
  expect(ref.current?.getAttribute("data-ajna-component")).toBe("empty");
  expect(ref.current?.contains(screen.getByRole("heading"))).toBe(true);
});
