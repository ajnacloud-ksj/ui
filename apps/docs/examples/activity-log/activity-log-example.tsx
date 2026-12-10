"use client";

import { type ActivityItem, ActivityLog } from "@ajnacloud/ui";

// A fixed clock and zone: the server and the browser render the same times.
const NOW = new Date("2026-12-10T12:00:00Z");
const minutesAgo = (m: number) =>
  new Date(NOW.getTime() - m * 60_000).toISOString();

const items: ActivityItem[] = [
  {
    id: "1",
    at: minutesAgo(5),
    sentence:
      "ravi@acme.example invited sam@acme.example to the organisation as Member.",
    where: { label: "Organisation", color: "#122450" },
  },
  {
    id: "2",
    at: minutesAgo(65),
    sentence:
      "ravi@acme.example changed the role of meera@acme.example in Plant Manager from Viewer to Member.",
    where: { label: "Plant Manager", color: "#1f6f43" },
    details: [{ label: "Role", value: "Viewer to Member" }],
    ids: ["4c1d0f6e-sample-actor", "9a7b2e31-sample-target"],
  },
  {
    id: "3",
    at: minutesAgo(60 * 26),
    sentence: "ravi@acme.example suspended kiran@acme.example.",
    where: { label: "Organisation", color: "#122450" },
  },
];

export function ActivityLogExample() {
  return (
    <ActivityLog
      label="Activity"
      dayHeadingLevel={3}
      now={() => NOW}
      timeZone="UTC"
      items={items}
      empty={<p>No changes yet.</p>}
    />
  );
}
