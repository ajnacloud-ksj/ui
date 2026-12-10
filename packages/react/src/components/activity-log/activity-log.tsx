"use client";

import { type ReactNode, useId, useState } from "react";

import { Badge } from "@/components/badge";
import { Button } from "@/components/button";
import { CopyButton } from "@/components/copy-button";
import { cn } from "@/utils";

import { dayKey, dayLabel, fullLabel, timeLabel } from "./days";

export interface ActivityDetail {
  label: string;
  value: ReactNode;
}

export interface ActivityItem {
  /** Stable and unique in the list. */
  id: string;
  /** When it happened: an ISO-8601 instant. */
  at: string;
  /** What happened, as one sentence in words (never a code or an id). */
  sentence: ReactNode;
  /** Where it happened, for example "Organisation" or an app's name. */
  where?: { label: string; color?: string };
  /** Shown on demand under the entry. */
  details?: readonly ActivityDetail[];
  /** Ids for support (people, records). Offered with a copy button in the details. */
  ids?: readonly string[];
  /** Only when the source records refusals or failures: "denied" and "error" are marked. */
  outcome?: "ok" | "denied" | "error";
  /** A small picture of the kind of change (decoration: the sentence says it in words). */
  icon?: ReactNode;
  /** The colour of the icon's circle. */
  tone?: ActivityTone;
}

export type ActivityTone =
  "neutral" | "accent" | "info" | "success" | "warning" | "danger";

const TONE: Record<ActivityTone, string> = {
  neutral: "bg-ajna-muted text-ajna-muted-foreground",
  accent: "bg-ajna-primary/10 text-ajna-primary",
  info: "bg-ajna-info-tint text-ajna-info",
  success: "bg-ajna-success-tint text-ajna-success",
  warning: "bg-ajna-warning-tint text-ajna-warning",
  danger: "bg-ajna-destructive-tint text-ajna-destructive-text",
};

export interface ActivityLogProps {
  /** The region's name, for example "Activity". */
  label: string;
  /** The day headings' level in the host's outline: one below the heading above the log. */
  dayHeadingLevel: 2 | 3 | 4 | 5;
  /** Newest first. */
  items: readonly ActivityItem[];
  /** What to show when `items` is empty: say what is empty and what to do. */
  empty: ReactNode;
  /** The days and times are calendar days in this zone. Leave it out for the browser's zone. */
  timeZone?: string;
  /** The clock, for tests. */
  now?: () => Date;
  /** The host has older entries: show the button. */
  hasMore?: boolean;
  onShowOlder?: () => void;
  /** An older page is loading: the button waits. */
  loadingOlder?: boolean;
  className?: string;
}

const OUTCOME_LABEL = { denied: "Refused", error: "Failed" } as const;

function Entry({
  item,
  now,
  timeZone,
  first,
}: {
  item: ActivityItem;
  now: Date;
  timeZone: string | undefined;
  first: boolean;
}) {
  const [open, setOpen] = useState(false);
  const detailsId = useId();
  const at = new Date(item.at);
  const tone = item.tone ?? "neutral";
  return (
    <li className={cn("py-3", !first && "border-t border-ajna-border")}>
      {/* A fixed grid: the icon, the sentence (it wraps in its own column), and one group
          with the place, the time and Details. On a phone the group goes under the sentence. */}
      <div className="grid grid-cols-[2rem_minmax(0,1fr)] items-start gap-x-3 gap-y-1.5 sm:grid-cols-[2rem_minmax(0,1fr)_auto]">
        <span
          aria-hidden="true"
          data-slot="activity-icon"
          data-tone={tone}
          className={cn(
            "flex size-8 items-center justify-center rounded-full text-sm font-semibold [&>svg]:size-4",
            TONE[tone],
          )}
        >
          {item.icon}
        </span>
        <p className="m-0 min-w-0 self-center leading-relaxed">
          {item.sentence}
        </p>
        <div
          data-slot="activity-meta"
          className="col-start-2 flex flex-wrap items-center gap-x-3 gap-y-1 sm:col-start-3 sm:flex-nowrap sm:justify-end"
        >
          {item.outcome && item.outcome !== "ok" && (
            <Badge variant="destructive">{OUTCOME_LABEL[item.outcome]}</Badge>
          )}
          {item.where && (
            <Badge variant="outline">
              <span
                aria-hidden="true"
                data-slot="activity-place-dot"
                className={cn(
                  "size-2 rounded-[2px]",
                  !item.where.color && "bg-ajna-muted-foreground",
                )}
                style={
                  item.where.color
                    ? { background: item.where.color }
                    : undefined
                }
              />
              {item.where.label}
            </Badge>
          )}
          <time
            dateTime={item.at}
            className="whitespace-nowrap text-sm text-ajna-muted-foreground"
          >
            {timeLabel(at, now, timeZone)}
          </time>
          <Button
            variant="ghost"
            size="sm"
            className="text-ajna-primary"
            aria-expanded={open}
            aria-controls={detailsId}
            onClick={() => setOpen((o) => !o)}
          >
            {open ? "Hide details" : "Details"}
          </Button>
        </div>
        {open && (
          <dl
            id={detailsId}
            className="col-span-full m-0 grid grid-cols-[minmax(0,10rem)_minmax(0,1fr)] gap-x-4 gap-y-2 rounded-ajna-base border border-ajna-border bg-ajna-muted p-3 text-sm sm:col-start-2"
          >
            {item.details?.map((d) => (
              <div key={d.label} className="contents">
                <dt className="text-ajna-muted-foreground">{d.label}</dt>
                <dd className="m-0">{d.value}</dd>
              </div>
            ))}
            <div className="contents">
              <dt className="text-ajna-muted-foreground">When</dt>
              <dd className="m-0">{fullLabel(at, timeZone)}</dd>
            </div>
            {item.ids?.length ? (
              <div className="contents">
                <dt className="text-ajna-muted-foreground">Reference</dt>
                <dd className="m-0 flex flex-wrap items-center gap-2">
                  <span className="text-ajna-muted-foreground">
                    Ids, for support
                  </span>
                  <CopyButton
                    value={item.ids.join("\n")}
                    copyLabel="Copy ids"
                    copiedLabel="Ids copied"
                    variant="secondary"
                    size="sm"
                  >
                    Copy ids
                  </CopyButton>
                </dd>
              </div>
            ) : null}
          </dl>
        )}
      </div>
    </li>
  );
}

/**
 * A list of changes in words, grouped by day: who did what, where and when, with the details
 * on demand. The host turns its records into sentences; this list only shows them.
 */
export function ActivityLog({
  label,
  dayHeadingLevel,
  items,
  empty,
  timeZone,
  now = () => new Date(),
  hasMore,
  onShowOlder,
  loadingOlder,
  className,
}: ActivityLogProps) {
  const groupId = useId();
  const Day = `h${dayHeadingLevel}` as const;
  const clock = now();
  if (items.length === 0)
    return (
      <section aria-label={label} className={className}>
        {empty}
      </section>
    );
  const days: { key: string; label: string; items: ActivityItem[] }[] = [];
  for (const item of items) {
    const at = new Date(item.at);
    const key = dayKey(at, timeZone);
    const last = days[days.length - 1];
    if (last && last.key === key) last.items.push(item);
    else
      days.push({ key, label: dayLabel(at, clock, timeZone), items: [item] });
  }
  return (
    <section
      aria-label={label}
      data-ajna-component="activity-log"
      className={cn("font-ajna text-ajna-foreground", className)}
    >
      {days.map((day) => {
        const headingId = `${groupId}-${day.key}`;
        return (
          <div key={day.key}>
            <Day
              id={headingId}
              className="mb-1 mt-4 flex items-center gap-3 text-sm font-bold text-ajna-muted-foreground"
            >
              {day.label}
              <span aria-hidden="true" className="h-px flex-1 bg-ajna-border" />
            </Day>
            <ol aria-labelledby={headingId} className="m-0 list-none p-0">
              {day.items.map((item, i) => (
                <Entry
                  key={item.id}
                  item={item}
                  now={clock}
                  timeZone={timeZone}
                  first={i === 0}
                />
              ))}
            </ol>
          </div>
        );
      })}
      {hasMore && onShowOlder && (
        <div className="flex justify-center pt-4">
          <Button
            variant="secondary"
            onClick={onShowOlder}
            disabled={loadingOlder}
          >
            {loadingOlder ? "Loading older activity…" : "Show older activity"}
          </Button>
        </div>
      )}
    </section>
  );
}
