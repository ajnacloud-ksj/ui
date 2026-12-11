import { render, screen, within } from "@testing-library/react";
import { createRef } from "react";
import { expect, it } from "vitest";

import { PageHeader } from ".";

it("gives the page one h1, its purpose line, and its actions", () => {
  render(
    <PageHeader
      title="Members of Acme Nurseries"
      description="Every member of the organisation and its apps."
      actions={<button type="button">Invite a person</button>}
    />,
  );
  const heading = screen.getByRole("heading", { level: 1 });
  expect(heading.textContent).toBe("Members of Acme Nurseries");
  expect(
    screen.getByText("Every member of the organisation and its apps."),
  ).toBeTruthy();
  expect(screen.getByRole("button", { name: "Invite a person" })).toBeTruthy();
});

it("puts the breadcrumb before the heading, in a labelled nav", () => {
  render(
    <PageHeader
      title="Members of Plant Manager"
      breadcrumb={
        <ol>
          <li>Apps</li>
          <li>Plant Manager</li>
          <li aria-current="page">Members</li>
        </ol>
      }
    />,
  );
  const nav = screen.getByRole("navigation", { name: "Breadcrumb" });
  const heading = screen.getByRole("heading", { level: 1 });
  expect(
    nav.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  expect(within(nav).getByText("Members").getAttribute("aria-current")).toBe(
    "page",
  );
});

it("shows the media as decoration, never in the heading's name", () => {
  render(<PageHeader title="Plant Manager" media={<span>P</span>} />);
  const media = screen.getByText("P").parentElement;
  expect(media?.getAttribute("aria-hidden")).toBe("true");
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
    "Plant Manager",
  );
});

it("says the count beside the title, and 0 is a count", () => {
  const { rerender } = render(<PageHeader title="Members" count={6} />);
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
    "Members (6)",
  );
  rerender(<PageHeader title="Members" count={0} />);
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
    "Members (0)",
  );
});

it("wraps the actions below the title on a narrow screen (never squeezes the title)", () => {
  render(
    <PageHeader
      title="Members"
      actions={<button type="button">Invite</button>}
    />,
  );
  const block = screen
    .getByRole("heading", { level: 1 })
    .closest("[data-slot='page-header-title']") as HTMLElement;
  expect(block.style.flex).toBe("1 1 20rem");
});

it("renders only what it is given", () => {
  const ref = createRef<HTMLDivElement>();
  const { container } = render(<PageHeader ref={ref} title="Settings" />);
  expect(screen.queryByRole("navigation")).toBeNull();
  expect(container.querySelector("p")).toBeNull();
  expect(ref.current?.getAttribute("data-ajna-component")).toBe("page-header");
});

it("sets the page title at 28 px, weight 900 (the approved boards)", () => {
  render(<PageHeader title="Members of Acme Nurseries" />);
  const heading = screen.getByRole("heading", { level: 1 });
  expect(heading.className).toContain("text-[1.75rem]");
  expect(heading.className).toContain("font-black");
});
