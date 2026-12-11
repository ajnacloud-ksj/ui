/** Words for how long ago an instant was: "90 min ago", "3 hours ago", "12 days ago". */
export function ago(atSeconds: number, nowSeconds: number): string {
  const s = Math.max(0, nowSeconds - atSeconds);
  const min = Math.floor(s / 60);
  if (min < 1) return "just now";
  if (min < 120) return `${min} min ago`;
  const hours = Math.floor(min / 60);
  if (hours < 48) return `${hours} hours ago`;
  const days = Math.floor(hours / 24);
  if (days < 21) return `${days} days ago`;
  const weeks = Math.floor(days / 7);
  if (days < 75) return `${weeks} weeks ago`;
  const months = Math.floor(days / 30);
  if (months < 24) return `${months} months ago`;
  return `${Math.floor(days / 365)} years ago`;
}

/** "Invitation ends in 6 days", "… in 5 hours", or "Invitation ended". Null when the expiry is
 *  missing or not a finite number of seconds: the row then shows "Invited" with no line, never NaN. */
export function inviteEnds(
  expiresSeconds: unknown,
  nowSeconds: number,
): string | null {
  if (typeof expiresSeconds !== "number" || !Number.isFinite(expiresSeconds))
    return null;
  const left = expiresSeconds - nowSeconds;
  if (left <= 0) return "Invitation ended";
  const hours = Math.floor(left / 3600);
  if (hours < 48)
    return `Invitation ends in ${Math.max(1, hours)} hour${hours === 1 ? "" : "s"}`;
  return `Invitation ends in ${Math.floor(hours / 24)} days`;
}

/** An ISO instant in epoch seconds; NaN for a value that is not a date. */
export function seconds(iso: string): number {
  return Date.parse(iso) / 1000;
}

/** Two letters for an avatar: "Asha Verma" -> "AV", "ravi.kumar@x" -> "RK", "sam@x" -> "SA". */
export function initials(label: string): string {
  const local = label.includes("@") ? label.split("@")[0] : label;
  const words = local.split(/[\s._-]+/).filter(Boolean);
  const letters =
    words.length > 1
      ? words[0][0] + words[1][0]
      : (words[0] ?? "?").slice(0, 2);
  return letters.toUpperCase();
}
