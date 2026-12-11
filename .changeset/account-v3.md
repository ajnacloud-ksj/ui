---
"@ajnacloud/ui": minor
---

AccountScreen follows the approved v3 board:

- A page header with the person's initials, "My account" and one line under it.
- A Profile card: the name with "Save the name", and the email shown read-only.
- A Sign-in card with three rows, each with one action. "Change the password" and "Replace the authenticator" (or "Set up an authenticator") open their forms under the row. The authenticator row says "Set up" or "Not set up".
- "Where you are a member": each place with its kind (Organisation or App) and "Role: <Role>". The line "An organisation owner is a member of every app automatically." shows only when the person owns an organisation.
- "Sign out everywhere" is a row of the Sign-in card, shown ONLY when the host passes `onSignedOutEverywhere`. The route is `POST /v1/me/sign-out-everywhere`, and the host says where the person lands after it. It asks for a confirmation first; after success, the screen calls the host's function. Before, the button lived inside the session list, so a host that turned the list off (the portal) had none.
- AccountScreen takes an optional `onSignInAgain`, as the Members, Roles and Settings screens do. When a step-up change (Sign out everywhere, the authenticator) is refused because the sign-in is older than an hour (403 `reauth`), its banner shows a "Sign in again" button that calls it. Nothing signs out on that refusal.
