# Platform sign-in (`src/auth`)

The Ajna platform sign-in, the app session and the Members block. They ship inside `@ajnacloud/ui` (owner, 2026-11-26: "include in the UI package only for now"), and they are kept **separable** so a later move into its own library is a move, not a rewrite ("later we will separate into a new lib"):

- this folder imports only its own files, `@/components/*` (the public design components) and the packages listed below;
- no design component imports from this folder (`auth-boundary.test.ts` fails otherwise);
- the subpath exports in the table below are the only public surface: nothing here is in the root `@ajnacloud/ui` entry.

| Import                       | Who uses it                                                  | What it is                                                                                                                   |
| ---------------------------- | ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| `@ajnacloud/ui/signin`       | the platform sign-in hosts only (the portal and the cockpit) | the sign-in screens, on the host's own steps routes (`POST /v1/auth/signin/*`); no identity-provider code                    |
| `@ajnacloud/ui/session`      | every app UI                                                 | the app's session: boot from the cookie session, the axios interceptor, refresh, sign-out, the idle timeout, the route guard |
| `@ajnacloud/ui/members`      | an app's own user-management screen                          | `MembersBlock` and `membersApi()` for the app's `/v1/users` routes                                                           |
| `@ajnacloud/ui/account`      | the portal, the cockpit and the apps                         | `AccountScreen` and `accountApi()` for the person's own `/v1/me…` routes                                                     |
| `@ajnacloud/ui/org-settings` | the portal                                                   | `OrgSettingsScreen` and `orgSettingsApi()` for an org's `/v1/scopes/{scope}/settings`                                        |
| `@ajnacloud/ui/capabilities` | every app UI                                                 | `hasCapability()` and `forbiddenMessage()`: "may this person do X" and the sentence for a 403 `forbidden`                    |
| `@ajnacloud/ui/branding`     | every app UI                                                 | `useOrgBrand()` and `BrandLogo`: the organisation's logo and name, or the app's own brand, by one rule                       |

**Optional peers:** `axios` (only the `./session` interceptor) and `@tanstack/react-query` 5 (only `./branding`). The package has no identity-provider SDK: `./signin` talks only to the host's own backend.

Consumers pin an **exact** version in `package.json` and the lockfile, so a new version never arrives silently.

## `./signin`

- **One flow for every provider.** The page posts each step to the host's own backend (`POST /v1/auth/signin/password`, `/totp`, `/mfa-setup/begin`, `/mfa-setup/verify`, `/new-password`, `/forgot`, `/forgot/confirm`). The backend's login brick talks to the identity provider: Cognito in the cloud, Keycloak locally and on-prem. The browser never talks to a provider, and the page is the same on both.
- **The page holds no token and no provider session.** The state between steps is the backend's, behind an HttpOnly cookie. The last step sets the session cookies. Nothing is stored in `localStorage` or `sessionStorage`. The page sends the password over same-origin TLS to its own backend only.
- **Every sign-in step is on our page:** password, the authenticator code (TOTP), MFA setup with a QR code (only right after an invite's new password; otherwise the answer is `mfa_reset_required`), the first sign-in from an invite (new password), forgot password, and "not a member of this organisation". A double submit answers `step_in_progress`; an expired pending request answers `request_expired`.
- **No-email accounts** sign in with a Login ID. On the org's page the person types only the handle, and the page adds `.<org>@users.invalid`.
- **The configuration comes at run time** from `GET /v1/auth/config` and is validated against build-time pins. It names no provider. The source holds no pool id, client id, endpoint or secret.

```tsx
import { fetchAuthConfig, SignInPage } from "@ajnacloud/ui/signin";

const config = await fetchAuthConfig({ logoHosts, doorZone, apiBase: "/api" });
<SignInPage
  config={config}
  request={new URLSearchParams(location.search).get("request")}
  onDone={(next) => window.location.assign(next)}
/>;
```

The host must:

- add `node_modules/@ajnacloud/ui/dist/**/*.js` to Tailwind `content`, next to `@ajnacloud/ui`;
- keep the CSP `connect-src` to `'self'` (the page calls only its own backend);
- only where Cognito threat protection is used: pin its pool in `collectorPoolIds`, allow that one script in the CSP `script-src` (`https://amazon-cognito-assets.<region>.amazoncognito.com`, the exact host of `config.collector.url`), and load it only when `config.collector` is set. Its data goes to the host's backend, never to Cognito from the browser. If the script throws, the page signs in without its data.

## `./session`

Call `configureAppSession()` once in the app's entry point, before it renders. A prebuilt package cannot read the app's `import.meta.env`, so the app passes its own values:

```ts
import { configureAppSession } from "@ajnacloud/ui/session";

configureAppSession({
  apiUrl: import.meta.env.VITE_API_URL || import.meta.env.VITE_API_BASE || "",
  cockpitApiUrl: import.meta.env.VITE_COCKPIT_API_URL,
  portalOrgHost: import.meta.env.VITE_PORTAL_ORG_HOST,
  fallbackPortalHost: "portal.<your zone>",
});
```

The session throws if it is used before this call (a wiring fault, never a silent default). `axios` is an optional peer, needed only for `installSessionInterceptors`. See `src/session/README.md` for the flows.

## `./members`

`MembersBlock` lists, invites, changes roles, suspends, restores and removes an app's members. The platform membership service decides every rule; the block shows its answer. The error codes are exactly spec v1.6 section C's map (a test pins them).

Disable and enable follow `member_actions` from `GET /v1/users/me/capabilities` (SDK 4.10.0): `"h3"` uses suspend/restore, `"legacy"` uses lock/unlock. `setMemberAccess()` is the one place that chooses the verb. A missing or unknown value disables both actions with a message; it is never guessed. The legacy branch goes when every stack runs the cockpit membership adapter (`LEGACY_REMOVAL_CONDITION`).

### The scope screen: `ScopedMembers`

`ScopedMembers` is ONE Members screen for any scope: the platform, an org, or one app in an org (contract §14 and §14a). The cockpit, the portal and the apps only place it:

```tsx
import { ScopedMembers, scopeMembersApi } from "@ajnacloud/ui/members";

const api = scopeMembersApi({ apiBase: "/api", env: "dev" });

<ScopedMembers
  api={api}
  place={{ kind: "app", org: "acme", app: "pharma-qr" }}
/>;
```

- `env` is required (`"dev"` or `"prod"`, no default): the client sends it as `?env=` on every call, as the cockpit's scope routes require (else 400 `unknown_env`). The host gives its own env: the cockpit's DEV/PROD switch, or the env a portal or app is deployed in. A missing or unknown value stops the client at build time, by name. A host with no other source (an app, the portal) reads its env once with `loadScopeEnv({ apiBase })`, from its own `GET /v1/auth/config` (`env`; a 503 `unknown_env` passes through by name).
- A person with no record in the scope (`/me` answers 404 `not_member`, for example an operator on an org) sees "You are not a member of …", with no list and no Invite.
- The host never builds a scope id. The screen reads `GET /v1/scopes?org=<org>`, picks the entry for the place (an app by its name), and passes its `scope` through unchanged. A place the list does not have is an explicit error.
- A host that already holds a `GET /v1/scopes?org=<org>` answer (its nav, a cached answer is fine) passes it as `knownScopes={{ org, scopes }}`. A scope entry only names a scope; the screen still reads `/me` and the members itself. The screen then does not read the list again. It uses the answer only for the same org. Without it, or for another org, the screen reads the list once.
- `can()` reads only the capability list of `GET /v1/scopes/{scope}/me`. It never tests a role name.
- An invite offers only roles up to the actor's own, preselects the least one, and preselects an expiry of 7 days (1 to 14 days; always sent).
- Every change is confirmed first. The confirmation says the change is recorded in the audit trail.
- Admin changes need a fresh sign-in (`step_up_until`). The screen checks it every `STEP_UP_TICK_MS` and on window focus.
- An unknown role or status, and every error code, is its own visible state. A code outside the contract is shown by name.

### The role builder: `RoleBuilder`

`RoleBuilder` is the org admin's role builder for ONE app in that org (contract §7a). The host places it with the app's scope entry from `GET /v1/scopes`:

```tsx
<RoleBuilder api={api} scope={entry.scope} label={entry.label} />
```

- It lists the base roles (read-only) and the org's own roles for the app, with the labels of their capabilities and their version.
- A role is a name, one base role up to the composer's own (the least one preselected), and capabilities from the app's generated menu (`GET /v1/apps/{app_ns}/capability-menu`). The app namespace is read from the received scope id.
- A capability the composer does not hold is shown but cannot be given. Every problem is named before saving.
- A save is confirmed (the confirmation lists what changes), sends `expected_version` (0 creates), and makes a new version. A `version_conflict` is its own notice.
- "Versions" lists every version with who, when and what changed.
- `roles.define` (a step-up capability) shows the change actions. `members.read` alone shows the roles read-only.

`MembersBlock` goes when its hosts move to the scope API.

## `./account`

`env` (`"dev"` or `"prod"`, required, no default) is used only for the cockpit's `GET /v1/scopes?env=` name lookup of the memberships. The person's own `/v1/me…` routes are served by the host of one env and take none.

`AccountScreen` is ONE My account screen for the signed-in person (design: `portal-org-settings-my-account.md` §1, routes: roles doc §14c). The host gives `accountApi({ apiBase, env })` and the `passwordPolicy` of `GET /v1/auth/config`:

- the profile: the email (read-only) and the name;
- the password: the current and the new password, under the platform rule;
- the authenticator: add or replace it after a re-proof (the current password, plus the current code when one exists; a replace is confirmed) and within an hour of signing in; there is no removal;
- the sessions: "Sign out everywhere" always; each recorded sign-in, with "this session", and end one (each is confirmed). The list loads on its own, so a list that is not served never blocks the screen;
- the memberships: each org and app with its role, named from the cockpit's `GET /v1/scopes` (a scope it does not name says so); `onOpenMembership` lets the host open one.

`parts` leaves parts out (for example, an app shows only the password and the authenticator). Every error code is its own sentence; a code outside the contract is shown by name.

## `./org-settings`

`OrgSettingsScreen` is ONE Org settings screen for an org admin (design: `portal-org-settings-my-account.md` §2, routes: roles doc §14c). The host passes the org's entry from `GET /v1/scopes` and `orgSettingsApi({ apiBase, env })` (`env` required, no default: settings are per env, sent as `?env=`):

- the org name, the primary colour and the logo, each with the source of its value (org value, onboarding value or default); "Use the default" clears the org value;
- the org door, read-only, with a copy button;
- the security option "Every member must use an authenticator" (a member without one gets an emailed code at the next sign-in, then adds an authenticator);
- the audit trail with `audit.read`.

`settings.write` (a step-up capability) shows the changes; `scope.read` alone shows the values read-only. Only the changed values are saved, with `expected_version`, after a confirmation. A logo is uploaded only after the confirmation. A value source outside the contract stops every change, by name.

## Tests

- `pnpm --filter @ajnacloud/ui test` runs these with the design components' tests.
  - The state machine runs against a scripted fake of the steps routes (`machine.test.ts`); the HTTP client and the config parser are tested against the SDK's answer shapes (`http.test.ts`).
  - `auth-boundary.test.ts` keeps the folder separable.
- `pnpm test:package` packs `@ajnacloud/ui` and fails if a test file or the session test helper would ship, if any identity-provider SDK is a dependency, or if the root entry reaches this folder.

## `./people`

`PersonPicker` is ONE person picker for every app (roles contracts 7 and 8, design doc §14i). It lists the app's members from the app's own `GET /v1/people` (no roles), shows each person's name, and gives back only the `sub`. The host stores the `sub`, never the name: a name can change, the sub does not.

```tsx
import { PersonPicker, peopleApi } from "@ajnacloud/ui/people";

const api = peopleApi({ apiBase: "/api", tenant: "acme" });

<PersonPicker
  api={api}
  value={assignee}
  onChange={setAssignee}
  label="Assigned to"
  noneLabel="Unassigned"
/>;
```

- `tenant` is required (no default): every call sends it as `X-Tenant-ID`, so the list is the app's own scope.
- The email shows only when the server gives it (a `members.read` holder). An invitee who has not signed in yet (`pending: true`) has the email's local part as the name and the label "invited". The picker shows each row as given and hides none.
- `noneLabel` adds the "no person" choice (for example "Anyone" for a filter); `onChange` then gives `null`. Without it, a person must be chosen.
- The loading list, a 503 `people_unavailable` (with Try again), any other refusal, an empty list, and a chosen `sub` that is no longer listed are each their own visible state.

## `./capabilities`

One copy of the capability helpers for every app (ui#51). Access comes from the capabilities of the person's membership record (`GET /v1/auth/me` → `capabilities`), never from a role name.

```ts
import { forbiddenMessage, hasCapability } from "@ajnacloud/ui/capabilities";

hasCapability(session.capabilities, "app.items.write"); // false for an absent set
forbiddenMessage(refusal.capability, { "app.items.write": "changing items" });
// "You don't have access to changing items. Ask an admin of your organisation if you need it."
```

- `hasCapability(capabilities, capability)`: an absent or non-array set holds nothing (no fallback).
- `forbiddenMessage(capability, appSubjects?)` takes any value from the server. A non-string or unknown name gives "this action"; server text is never shown. Prototype keys never match.
- `PLATFORM_CAPABILITY_SUBJECTS` gives the wording for the platform capabilities (`scope.read`, `data.write`, `data.export`, `data.import`, `audit.read`, `settings.write`, `members.read`, `scope.delete`). It wins over `appSubjects`, so every app uses the same words. The app's `appSubjects` names only its own `app.*` capabilities.

## `./branding`

One copy of the organisation brand for every app: the logo, the name and the Powered-by line. The module names no app, no organisation, no host and no colour. The app supplies its own name, its mark and its credit words.

```tsx
import { useQuery } from "@tanstack/react-query";
import {
  BrandLogo,
  cachedTenantConfig,
  fetchTenantConfig,
  tenantConfigQuery,
  tenantConfigState,
  useOrgBrand,
} from "@ajnacloud/ui/branding";

const APP = {
  name: "Example App",
  logoUrl: "/example-mark.png",
  poweredBy: "Powered by Example App",
};
const readConfig = (slug: string) => fetchTenantConfig("/api", slug);

function SidebarBrand({ tenant }: { tenant: string }) {
  const read = useQuery(tenantConfigQuery(tenant, readConfig));
  const { config, status: configStatus } = tenantConfigState({
    tenant,
    data: read.data,
    isError: read.isError,
    cached: cachedTenantConfig(tenant),
  });
  const { brand, status } = useOrgBrand({
    app: APP,
    tenant,
    config,
    configStatus,
  });
  if (status === "failed")
    return <p>The organisation's settings could not be read.</p>;
  return (
    <div>
      <BrandLogo brand={brand} className="h-8 w-8 rounded-md" alt="" plate />
      <span>{brand?.name}</span>
      {brand?.poweredBy && <small>{brand.poweredBy}</small>}
    </div>
  );
}
```

The rules:

- **Only a platform logo makes an organisation brand.** `brand.org` is true only when the tenant config answer (`GET /v1/public/tenant/{slug}/config`) has a `logo_url` that passes `safeLogoUrl`. The name is the trimmed `display_name`. Without it, the name is the session's company name, and without that, the tenant id. If the organisation has no name at all, the name is the app's name.
- **The credit line under an organisation's brand is the app's own words.** The app passes them one time, in its brand object: `app.poweredBy`, "Powered by" and the product's name. `brand.poweredBy` is that text, trimmed. The app's screens show `brand.poweredBy`, and a printed or exported document shows it too: an app has no second copy of the words. When `app.poweredBy` is absent, empty, white space only or not a string, `brand.poweredBy` is `Powered by Ajna` (`POWERED_BY_LINE`).
- **With no platform logo, the brand is the app's own.** `brand.org` is false and `brand.poweredBy` is null, with or without `app.poweredBy`. The name is `ownName`, which the app calculates by its own rule. Without `ownName`, the name is the device's saved name, then the app's name. `brand.workspaceName` and `brand.accountName` are the organisation's name for an organisation brand. With no platform logo, they are `ownWorkspaceName` and `ownAccountName`, or the name. `firstText(...values)` and `slugTitle(slug)` help an app to write these inputs in one line.
- **A logo saved on the device is shown, but it never makes an organisation.** Pass it as `device: { name, logoUrl }`. It must pass `safeLogoUrl` and the load check. If it fails, the app's own mark is shown.
- **`safeLogoUrl(value, options?)` is the library's one rule for a logo address** (`shared/logo-url.ts`). The sign-in page uses the same rule. It accepts only a written `https://` address with a host, and it returns the parsed address, or null.
  - It refuses a username or password, an `@` before the path, a backslash, a control character, and an address longer than 2,048 characters (`LOGO_URL_MAX_LENGTH`).
  - It refuses white space in every position, outer white space too. It does not trim: the platform writes addresses that it validated.
  - It refuses `https:evil`, `https:/path`, `http:`, `data:`, `blob:`, `javascript:`, relative addresses and values that are not strings.
  - It always refuses the page's own host. A request to that host has the session cookies. `options.pageHost` replaces `location.hostname` (for a test or a server render).
  - With `options.hosts`, it accepts only those hosts, by exact match. Without `hosts`, it does not limit the host.
- **`logoHosts` limits the platform logo to a list of hosts.** Pass it to `useOrgBrand` or `resolveBrand`. It does not apply to a logo saved on the device, because the person selected that address. It does not apply to the app's own image.
- **A refused platform logo is not silent.** One console warning gives the reason (`not_https`, `own_host`, `host_not_listed` and others). It never gives the address. The app's own brand is shown.
- **The page loads the logo one time before it shows the logo** (`logoQuery`). The request sends no referrer. A host that does not answer in 10 seconds (`LOGO_LOAD_TIMEOUT_MS`) counts as a failure. A failed load is final for the page: it does not run again when a second reader mounts. One console warning names the failure.
- **A failed read of the config is the `failed` state.** `useOrgBrand` gives `{ status: "ready", brand }` or `{ status: "loading" | "failed", brand: null }`. It never gives the app's own brand for a failed read. The page shows an error with a retry action.
- **While `brand` is null, the page title shows the app's own name only** (`app.name`, from the app's constant). It does not show a workspace or an organisation name. When the status is `ready`, the title uses `brand.workspaceName`.

The parts:

- `useOrgBrand(options)` gives `{ brand, status }`. It takes the config and the state of the read as inputs (`config`, `configStatus`), so an app keeps its own reader of the tenant config. It needs the app's `QueryClientProvider`.
- `resolveBrand(input)` is the pure rule. `brandLogoSource(input)` names the logo that the load check runs for.
- `BrandLogo` renders a plain `<img>` with `referrerPolicy="no-referrer"`. `className` gives the size for the image and for everything that stands in its place. While the logo loads, an empty placeholder stands in its place. If the image fails, the organisation's initial stands in its place.
- `BrandLogo` shows `fallback` (the app's own mark, an icon for example) when there is no organisation logo. `plate` puts the image on a light plate for a dark surface. Pass `alt=""` when the name is visible next to the logo.
- `brand.logoState` is `default`, `custom`, `loading` or `failed`, for display text.
- `cachedBrandName({ app, config, tenant })` gives the name for a place with no query provider (a crash screen). It sends nothing.
- `POWERED_BY_LINE` is the platform's line, `Powered by Ajna`. The platform's sign-in page always shows it: no app and no branding changes it there. For an app's screens and documents, it is only the default of `brand.poweredBy`, for an app that passes no `app.poweredBy`.
- `countsForProgress` is the predicate for `useIsFetching({ predicate: countsForProgress })`. The logo query has `meta: { handlesOwnProgress: true }`, so the app's progress indicator leaves it out.
- `tenantConfigQuery(slug, fetcher)` and `prefetchTenantConfig(client, slug, fetcher)` give one shared read of the tenant config. `fetchTenantConfig(apiBase, slug)` is a fetcher with one rule. A 404 gives null (no config). Every other failure throws, so the query reads again (`TENANT_CONFIG_RETRIES`) and then is in its error state. `tenantConfigState()` changes the query's result into the inputs of `useOrgBrand`. Its `stale` flag is true when it gives the tab's copy after a failed read. `tenantConfigUrl` refuses a tenant that is not a slug (`..`, a path, an address): it throws and sends no request.
- `useBrandFavicon(brand, appIcon)` is opt-in. It sets the tab icon to the logo only after the logo passed `safeLogoUrl` and loaded. In every other case it restores the app's own icon (`appIcon`). It changes only the first `link[rel~="icon"]` of the page. Other icon links (more sizes, `apple-touch-icon`) keep the app's icon.

The app's own image (`app.logoUrl`) is an asset of the app. It does not go through `safeLogoUrl` or the load check.

The host must allow the logo's host in the CSP `img-src`.
