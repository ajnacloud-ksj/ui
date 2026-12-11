---
"@ajnacloud/ui": patch
---

My account polish:

- "Sign out everywhere" is an outlined destructive button (red border and text, no fill), as the board draws it.
- A step-up refusal (403 `reauth`) on My account is a warning banner, the same look as the "sign in again" state on Members, Roles and Settings. Other refusals stay destructive.
- The account confirmations have their own test id, `account-confirm` (OK: `account-confirm-ok`). `ConfirmRequest` takes `testId`; without it, the id stays `scope-members-confirm`.
