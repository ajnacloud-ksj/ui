/**
 * What the app's admin (possibly a customer's) reads about a custom-domain request: one plain
 * status word, one sentence that says what happens next or what to do, and one sentence per
 * refusal code. Mapped from the platform's domain registry (`status` / `status_code`). A code is
 * never part of a sentence: it is returned apart, for a small "Reference" line.
 * The app's admin cannot retry or remove a row: those are the platform team's (operator) actions,
 * so each sentence says when to ask them.
 */
import { DomainsError } from "./domains-api";
import type { DomainRow, DomainStatus } from "./domains-contract";

export type DomainTone =
  "secondary" | "warning" | "info" | "success" | "destructive";

export interface DomainState {
  label: string;
  tone: DomainTone;
  sentence: string;
  /** A failure's code, for the platform team (shown apart, never in the sentence). */
  reference?: string;
}

const STATES: Readonly<Record<Exclude<DomainStatus, "failed">, DomainState>> = {
  requested: {
    label: "Waiting for approval",
    tone: "warning",
    sentence:
      "The platform team reviews each new name. After approval, the DNS records to add appear here.",
  },
  approved: {
    label: "Preparing",
    tone: "info",
    sentence:
      "Approved. The platform is preparing the certificate. The DNS records appear here within a few minutes.",
  },
  waiting_dns: {
    label: "Add the DNS records",
    tone: "warning",
    sentence:
      "Add both records below at your DNS provider, exactly as shown. The name goes live after the platform finds them. This usually takes less than an hour.",
  },
  attaching: {
    label: "Connecting",
    tone: "info",
    sentence: "The records were found. The name is being connected to the app.",
  },
  active: {
    label: "Live",
    tone: "success",
    sentence:
      "People can open the app at this name. Keep both records in place.",
  },
  refused: {
    label: "Refused",
    tone: "secondary",
    sentence:
      "The platform team did not approve this name. Ask them why, or ask for another name.",
  },
  removing: {
    label: "Being removed",
    tone: "secondary",
    sentence: "The name is being taken off the app.",
  },
  removed: {
    label: "Removed",
    tone: "secondary",
    sentence:
      "This name no longer opens the app. You can ask for a name again.",
  },
};

/** A failed row's code, with what the app's admin does. */
export const FAILURE_SENTENCES: Readonly<Record<string, string>> = {
  validation_timed_out:
    "The records were not found in time. Check that both records are added exactly as shown, as DNS only (no proxy). Then ask your platform team to retry.",
  stack_failed:
    "Setting up the name failed on the platform side. The platform team got an alert. You do not need to do anything.",
  name_changed:
    "This app now serves another name. Ask your platform team to remove this request, then ask again.",
  remove_failed:
    "Removing the name did not finish. Ask your platform team to retry.",
  certificate_not_requested:
    "The certificate request did not start. Ask your platform team to retry.",
  env_not_provisionable:
    "This app environment cannot be set up now. Ask your platform team.",
};

const UNKNOWN_FAILURE =
  "The request stopped. Ask your platform team, and give them the reference shown here.";

export function domainState(
  row: Pick<DomainRow, "status" | "status_code">,
): DomainState {
  if (row.status === "failed") {
    const code = row.status_code || "unknown";
    return {
      label: "Needs attention",
      tone: "destructive",
      sentence: FAILURE_SENTENCES[code] ?? UNKNOWN_FAILURE,
      reference: code,
    };
  }
  return STATES[row.status];
}

/** States the platform still moves: the card reads them again until they settle. */
export const MOVING: ReadonlySet<DomainStatus> = new Set([
  "requested",
  "approved",
  "waiting_dns",
  "attaching",
  "removing",
]);
/** States that free the name: a new request may be made. */
export const ENDED: ReadonlySet<DomainStatus> = new Set(["refused", "removed"]);

/** The note under the records: the two mistakes that keep a name from going live. */
export const DNS_NOTE =
  "Add each record as DNS only. At Cloudflare and similar providers, turn the proxy off (grey cloud): a proxied record hides the name from the certificate check, and the name never goes live. If your provider adds your domain to the Name field by itself, enter only the part before it.";

const REFUSALS: Readonly<Record<string, string>> = {
  invalid_domain:
    "This is not a valid domain name. Enter a name such as app.example.com.",
  invalid_request:
    "The request was not complete. Enter one domain name, then try again.",
  not_in_this_slice:
    "This kind of name is not available yet. Ask for one exact name.",
  own_zone_domain:
    "This name is in the platform's own domain. Ask for a name in your own domain.",
  domain_not_available:
    "This name is not available. Ask for another name, or ask your platform team.",
  one_name_per_app_env:
    "This app already has a custom name here. Ask your platform team to remove it first.",
  app_env_has_another_name:
    "This app already has a custom name here. Ask your platform team to remove it first.",
  domain_onboarded:
    "This name is already in use on the platform. Ask your platform team.",
  hosted_signin_not_supported:
    "This app must use the platform sign-in before it can have a custom name. Ask your platform team.",
  org_not_a_tenant:
    "This organisation does not use this app here. Ask your platform team.",
  app_not_found: "The platform does not know this app. Ask your platform team.",
  platform_config_not_declared:
    "Custom names are not set up for this environment yet. Ask your platform team.",
  domain_request_limit: "Too many requests in the last hour. Try again later.",
  domain_rate_limited:
    "Too many tries in a short time. Wait a minute, then try again.",
  relay_rate_limited:
    "Too many tries in a short time. Wait a minute, then try again.",
  developer_env_only:
    "As a developer you can ask for a name in the developer environment only.",
  unknown_env:
    "This app's environment is not known to the platform. Ask your platform team.",
  domain_registry_unavailable:
    "Custom names are not available right now. Try again later.",
  relay_person_token_not_for_app:
    "Your session ended. Sign in again, then try again.",
  person_session_required: "Your session ended. Sign in again, then try again.",
  sign_in_required: "Your session ended. Sign in again, then try again.",
  env_mismatch: "Sign in at this app's own address, then try again.",
  relay_scope_not_own: "Open this page from your own organisation's address.",
  TENANT_REQUIRED: "Choose your organisation, then try again.",
  TENANT_INVALID: "Choose your organisation, then try again.",
  TENANT_HOST_MISMATCH: "Open this page from your own organisation's address.",
  dev_org_not_ready:
    "You need the app's admin role here to ask for a name. Ask your organisation's owner.",
  not_a_developer:
    "You need the app's admin role here to ask for a name. Ask your organisation's owner.",
  domain_relay_unavailable:
    "Custom names are not available right now. Try again later.",
  domain_relay_unreachable:
    "The platform did not answer. Try again in a few minutes.",
  domain_relay_bad_answer:
    "The platform gave an answer we cannot read. Try again later.",
  network: "The platform did not answer. Try again in a few minutes.",
  csrf_missing:
    "Your session is missing its security value. Sign in again, then try again.",
  tenant_missing:
    "This page did not say which organisation it is for. Contact your platform team.",
};

/** The sentence for an error from the domains client (or any other thrown value). No code in
 *  it: see :func:`domainsErrorReference`. */
export function domainsErrorMessage(error: unknown): string {
  if (error instanceof DomainsError) {
    if (error.code === "unexpected")
      return "The platform gave an unexpected answer. Try again later.";
    return (
      REFUSALS[error.code] ?? "The request was refused. Ask your platform team."
    );
  }
  return error instanceof Error ? error.message : "Unexpected error.";
}

/** The code behind an error, for a small "Reference" line (the server's own code when it is
 *  outside the contract), or "" for an error with no code. */
export function domainsErrorReference(error: unknown): string {
  if (!(error instanceof DomainsError)) return "";
  return error.code === "unexpected" ? (error.raw ?? "unexpected") : error.code;
}
