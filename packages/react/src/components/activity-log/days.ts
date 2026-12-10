/** Calendar parts of an instant in a time zone (undefined = the browser's own zone). */
function dayParts(at: Date, timeZone: string | undefined) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    year: "numeric",
    month: "numeric",
    day: "numeric",
  }).formatToParts(at);
  const part = (type: string) =>
    Number(parts.find((p) => p.type === type)?.value);
  return { y: part("year"), m: part("month"), d: part("day") };
}

function named(
  at: Date,
  timeZone: string | undefined,
  options: Intl.DateTimeFormatOptions,
): Record<string, string> {
  return Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { timeZone, ...options })
      .formatToParts(at)
      .map((p) => [p.type, p.value]),
  );
}

/** A stable key for the calendar day of `at` in the zone, e.g. "2026-12-10". */
export function dayKey(at: Date, timeZone: string | undefined): string {
  const { y, m, d } = dayParts(at, timeZone);
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** Whole calendar days from `at`'s day to `now`'s day, in the zone. */
function daysBefore(at: Date, now: Date, timeZone: string | undefined): number {
  const a = dayParts(at, timeZone);
  const n = dayParts(now, timeZone);
  return Math.round(
    (Date.UTC(n.y, n.m - 1, n.d) - Date.UTC(a.y, a.m - 1, a.d)) / 86_400_000,
  );
}

/** "Today", "Yesterday", "Saturday 5 December" (this week), "28 November", "1 June 2025". */
export function dayLabel(
  at: Date,
  now: Date,
  timeZone: string | undefined,
): string {
  const before = daysBefore(at, now, timeZone);
  if (before <= 0) return "Today";
  if (before === 1) return "Yesterday";
  const p = named(at, timeZone, {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  if (before < 7) return `${p.weekday} ${p.day} ${p.month}`;
  const sameYear = dayParts(now, timeZone).y === Number(p.year);
  return sameYear ? `${p.day} ${p.month}` : `${p.day} ${p.month} ${p.year}`;
}

function ago(at: Date, now: Date): string {
  const minutes = Math.floor((now.getTime() - at.getTime()) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  return hours === 1 ? "1 hour ago" : `${hours} hours ago`;
}

/** "11:55 · 5 min ago" for today; "15:30" for any other day. */
export function timeLabel(
  at: Date,
  now: Date,
  timeZone: string | undefined,
): string {
  const p = named(at, timeZone, {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const clock = `${p.hour}:${p.minute}`;
  return daysBefore(at, now, timeZone) <= 0
    ? `${clock} · ${ago(at, now)}`
    : clock;
}

/** The full date and time, e.g. "Wednesday 9 December 2026, 15:30 UTC". */
export function fullLabel(at: Date, timeZone: string | undefined): string {
  const p = named(at, timeZone, {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZoneName: "short",
  });
  return `${p.weekday} ${p.day} ${p.month} ${p.year}, ${p.hour}:${p.minute} ${p.timeZoneName}`;
}
