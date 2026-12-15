/**
 * The org portal: where people sign in, and where the app sends them after a sign-out.
 *
 * - The door's `portal_address`, from the cockpit's resolver (doors.ts; custom-domain design
 *   §9): the one source on every door, custom hosts included.
 * - Without a door (the bare app host, local dev, an unreachable resolver): the app's pinned
 *   portalOrgHost setting (configureAppSession) when set, else the fallbackPortalHost setting.
 *   The host's labels are never counted.
 *
 * The door is the page's own (loaded at boot), so no host is passed.
 */
import { sessionConfig } from "./config";
import { currentDoor } from "./doors";

export function resolvePortalUrl(): string {
  const door = currentDoor();
  if (door) return door.portalAddress;
  const { portalOrgHost: configured, fallbackPortalHost } = sessionConfig();
  // Validated by configureAppSession: a plain host in the platform zone.
  if (configured) return `https://${configured}`;
  return `https://${fallbackPortalHost}`;
}

/**
 * Where a sign-out goes: the portal, still signed in there. This app is not the identity
 * surface, so its sign-out ends only this app's session; a full sign-out is one click away at
 * the portal. `signed_out` names this app's host, and `reason=idle` says the idle timeout ended
 * the session (the portal does not read either yet; both are harmless until it does).
 */
export function portalSignOutUrl(
  reason: "user" | "idle" = "user",
  location: Pick<Location, "hostname" | "host"> = window.location,
): string {
  const url = new URL(resolvePortalUrl());
  url.searchParams.set("signed_out", location.host);
  if (reason === "idle") url.searchParams.set("reason", "idle");
  return url.toString();
}
