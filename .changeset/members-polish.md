---
"@ajnacloud/ui": minor
---

The Members and Roles screens follow the approved boards more closely:

- A new theme token, `link` (blue in light and dark), is used for "Details" in ActivityLog. A host that sets `primary` to its brand colour keeps links blue.
- Tabs, underline variant, for every host: the active label is the foreground colour and semibold, and its line is the foreground colour. Before, both were the primary colour.
- PageHeader: the page title is 28 px, weight 900.
- A member's status badge is 12 px and bold.
- Members, Activity tab: the org page's place chip says "Organisation". A line under the list says the tab loads when it opens.
- Roles: the step-up banner says "Sign in again to change roles", and role names show capitalised, as on the Members page.
- An invited member whose expiry is missing or not a number shows "Invited" with no "ends" line. Before, it read "Invitation ends in NaN days".
- A disabled primary or destructive Button uses the muted tokens, so it looks disabled in dark mode too (ui #96).
