import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";

import { type ActivityItem, ActivityLog } from ".";

// Thursday 10 December 2026, 12:00 UTC.
const NOW = new Date("2026-12-10T12:00:00Z");
const now = () => NOW;

const items: ActivityItem[] = [
  {
    id: "a",
    at: "2026-12-10T11:55:00Z",
    sentence: "ravi@acme.example invited sam@acme.example as Member.",
    where: { label: "Organisation" },
  },
  {
    id: "b",
    at: "2026-12-10T10:50:00Z",
    sentence: "ravi@acme.example changed the role of meera@acme.example.",
    where: { label: "Plant Manager" },
    details: [{ label: "Role", value: "Viewer to Member" }],
    ids: ["sub-ravi", "sub-meera"],
    icon: <span>R</span>,
    tone: "accent",
  },
  {
    id: "c",
    at: "2026-12-09T15:30:00Z",
    sentence: "ravi@acme.example suspended kiran@acme.example.",
  },
  {
    id: "d",
    at: "2026-12-05T17:30:00Z",
    sentence: "asha@acme.example joined Plant Manager.",
  },
  {
    id: "e",
    at: "2026-11-28T17:30:00Z",
    sentence: "asha@acme.example created the role Approver.",
  },
  {
    id: "f",
    at: "2025-06-01T09:00:00Z",
    sentence: "asha@acme.example created the organisation.",
  },
];

function show(props: Partial<Parameters<typeof ActivityLog>[0]> = {}) {
  return render(
    <ActivityLog
      label="Activity"
      dayHeadingLevel={3}
      items={items}
      now={now}
      timeZone="UTC"
      empty={<p>No activity yet.</p>}
      {...props}
    />,
  );
}

it("groups the entries by day, with words for the near days", () => {
  show();
  const days = screen
    .getAllByRole("heading", { level: 3 })
    .map((h) => h.textContent);
  expect(days).toEqual([
    "Today",
    "Yesterday",
    "Saturday 5 December",
    "28 November",
    "1 June 2025",
  ]);
});

it("keeps each entry under its own day, in the given order", () => {
  show();
  const today = screen.getByRole("list", { name: "Today" });
  const sentences = within(today)
    .getAllByRole("listitem")
    .map((li) => li.querySelector("p")?.textContent);
  expect(sentences).toEqual([
    "ravi@acme.example invited sam@acme.example as Member.",
    "ravi@acme.example changed the role of meera@acme.example.",
  ]);
});

it("gives today's time with how long ago, and other days the time only", () => {
  show();
  expect(screen.getByText("11:55 · 5 min ago")).toBeTruthy();
  expect(screen.getByText("10:50 · 1 hour ago")).toBeTruthy();
  expect(screen.getByText("15:30")).toBeTruthy();
});

it("names where each change happened", () => {
  show();
  expect(screen.getByText("Organisation")).toBeTruthy();
  expect(screen.getByText("Plant Manager")).toBeTruthy();
});

function roleChange() {
  return screen
    .getByText("ravi@acme.example changed the role of meera@acme.example.")
    .closest("li") as HTMLElement;
}

it("opens the details on demand, with the ids to copy", async () => {
  show();
  const toggle = within(roleChange()).getByRole("button", { name: "Details" });
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  expect(screen.queryByText("Viewer to Member")).toBeNull();
  await userEvent.click(toggle);
  expect(toggle.getAttribute("aria-expanded")).toBe("true");
  expect(toggle.textContent).toBe("Hide details");
  expect(screen.getByText("Viewer to Member")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Copy ids" })).toBeTruthy();
});

it("lets a sentence take its own line on a narrow screen (never squeezed beside the time)", () => {
  show();
  // jsdom has no layout: check the grid placement. Under 640 px the meta group sits in the
  // sentence's column on the next row; from 640 px it takes the third column.
  const meta = roleChange().querySelector("[data-slot='activity-meta']");
  expect(meta?.className).toContain("col-start-2");
  expect(meta?.className).toContain("sm:col-start-3");
  const grid = meta?.parentElement;
  expect(grid?.className).toContain("grid-cols-[2rem_minmax(0,1fr)]");
});

it("names the copy button in visible words", async () => {
  show();
  await userEvent.click(
    within(roleChange()).getByRole("button", { name: "Details" }),
  );
  const label = screen
    .getByRole("button", { name: "Copy ids" })
    .querySelector("[data-ajna-component='copy-button-label']");
  expect(label?.textContent).toBe("Copy ids");
  expect(label?.className).not.toContain("sr-only");
});

it("offers Details on every entry: at least the full date and time", async () => {
  show();
  const toggles = screen.getAllByRole("button", { name: "Details" });
  expect(toggles).toHaveLength(items.length);
  await userEvent.click(toggles[2]);
  expect(screen.getByText("When")).toBeTruthy();
  expect(screen.getByText("Wednesday 9 December 2026, 15:30 UTC")).toBeTruthy();
});

it("keeps the place, the time and Details in one group at the end of each row", () => {
  show();
  const [first] = screen.getAllByRole("listitem");
  const meta = first.querySelector("[data-slot='activity-meta']");
  expect(meta?.textContent).toContain("Organisation");
  expect(meta?.textContent).toContain("11:55 · 5 min ago");
  expect(meta?.querySelector("button")?.textContent).toBe("Details");
});

it("shows the place as a badge with a dot", () => {
  show();
  const place = screen
    .getByText("Plant Manager")
    .closest("[data-ajna-component='badge']");
  expect(place?.querySelector("[data-slot='activity-place-dot']")).toBeTruthy();
});

it("draws the kind's icon as decoration, in its tone", () => {
  show();
  const icon = screen.getByText("R").closest("[data-slot='activity-icon']");
  expect(icon?.getAttribute("aria-hidden")).toBe("true");
  expect(icon?.getAttribute("data-tone")).toBe("accent");
});

it("shows older entries only when the host has more", async () => {
  const onShowOlder = vi.fn();
  const { rerender } = show();
  expect(
    screen.queryByRole("button", { name: "Show older activity" }),
  ).toBeNull();
  rerender(
    <ActivityLog
      label="Activity"
      dayHeadingLevel={3}
      items={items}
      now={now}
      timeZone="UTC"
      empty={<p>No activity yet.</p>}
      hasMore
      onShowOlder={onShowOlder}
    />,
  );
  await userEvent.click(
    screen.getByRole("button", { name: "Show older activity" }),
  );
  expect(onShowOlder).toHaveBeenCalledTimes(1);
});

it("shows the host's empty state when there are no entries", () => {
  show({ items: [] });
  expect(screen.getByText("No activity yet.")).toBeTruthy();
  expect(screen.queryByRole("heading", { level: 3 })).toBeNull();
});

it("marks a refused or failed change only when the entry says so", () => {
  show({
    items: [
      {
        id: "x",
        at: "2026-12-10T11:00:00Z",
        sentence: "A change.",
        outcome: "denied",
      },
      { id: "y", at: "2026-12-10T10:00:00Z", sentence: "Another change." },
    ],
  });
  expect(screen.getAllByText("Refused")).toHaveLength(1);
});

it("draws Details as a link, in the link colour (the approved boards)", () => {
  show();
  const toggle = within(roleChange()).getByRole("button", { name: "Details" });
  expect(toggle.className).toContain("text-ajna-link");
  expect(toggle.className).not.toContain("text-ajna-primary");
});
