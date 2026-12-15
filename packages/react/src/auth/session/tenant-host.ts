/**
 * Which tenant, if any, this page serves: the value for `X-Tenant-ID` and the tenant config
 * lookup.
 *
 * The ONE source is the door the cockpit's resolver answered for the page's host (doors.ts,
 * custom-domain design §4, §9): its `org`. A custom host (`takshaai-test.triviz.cloud`), an app
 * domain (`acme.takshaai.tech`) and a platform door (`acme.takshaai.samagra.cloud`) all name
 * their org this way. No answer (the bare app host, an unknown host, an unreachable resolver)
 * means NO tenant: nothing is read from the host's shape, and no tenant is guessed.
 *
 * Local dev only: with no cockpit URL, `<tenant>.<app>.localhost` names `<tenant>` (doors.ts).
 *
 * On a host with no tenant no `X-Tenant-ID` is sent. The bare app host cannot sign in at all
 * (bff-signin.ts says to use the organisation's address).
 *
 * The slug is returned exactly as the resolver spells it (hyphens kept: the SDK reads the
 * tenant unchanged).
 */
import { doorTenant } from "./doors";

/** The tenant the current page's door names, or "" — the value for `X-Tenant-ID`. */
export function currentTenantSlug(): string {
  return doorTenant();
}
