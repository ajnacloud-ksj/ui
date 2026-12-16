/**
 * The app's custom-domain rows, as the cockpit's APP routes answer them (ajna-cockpit-backend
 * `src/handlers/domain_requests.py` `_public_view`), through the app backend's relay
 * (ajna-cloud-sdk `ajna_cloud/handlers/domain_relay.py`: `GET` and `POST /v1/domain-requests`).
 * No person data, no account data: what the app's admin needs to add the DNS records.
 */

/** The registry's states (`src/config/domain_registry.py` STATUSES). */
export const DOMAIN_STATUSES = [
  "requested",
  "approved",
  "waiting_dns",
  "attaching",
  "active",
  "failed",
  "refused",
  "removing",
  "removed",
] as const;
export type DomainStatus = (typeof DOMAIN_STATUSES)[number];

/** One DNS record to add at the domain's DNS provider (`domain_progress._records`). */
export interface DomainRecord {
  type: string;
  name: string;
  value: string;
  /** "validation": proves the name for the certificate; "routing": sends visitors to the app. */
  purpose: "validation" | "routing" | string;
}

/** A row as the app page sees it (`_public_view`): exactly these fields. */
export interface DomainRow {
  id: string;
  domain: string;
  domain_unicode: string;
  kind: string;
  shape: string;
  status: DomainStatus;
  /** A failure's code (design §10), "" otherwise. */
  status_code: string;
  dns_mode: string;
  records: DomainRecord[];
  requested_role: string;
  requested_at: string;
  approved_at: string;
  active_at: string;
  checked_at: string;
}

/**
 * The codes the relay and the cockpit answer on these routes, each with its own sentence in
 * `domain-status.ts`. A code outside this list is shown as "unexpected", with the code itself.
 */
export const DOMAINS_ERROR_CODES = [
  // the request itself (domain_registry / domain_checks)
  "invalid_domain",
  "invalid_request",
  "not_in_this_slice",
  "own_zone_domain",
  "domain_not_available",
  "one_name_per_app_env",
  "app_env_has_another_name",
  "domain_onboarded",
  "hosted_signin_not_supported",
  "org_not_a_tenant",
  "app_not_found",
  "platform_config_not_declared",
  "domain_request_limit",
  "domain_rate_limited",
  "developer_env_only",
  "unknown_env",
  "domain_registry_unavailable",
  // who may ask (the person proof, the admin or developer record)
  "relay_person_token_not_for_app",
  "env_mismatch",
  "relay_scope_not_own",
  "relay_rate_limited",
  "dev_org_not_ready",
  "not_a_developer",
  // the app backend's relay
  "person_session_required",
  "domain_relay_unavailable",
  "domain_relay_unreachable",
  "domain_relay_bad_answer",
  "TENANT_REQUIRED",
  "TENANT_INVALID",
  "TENANT_HOST_MISMATCH",
] as const;
export type DomainsErrorCode = (typeof DOMAINS_ERROR_CODES)[number];
