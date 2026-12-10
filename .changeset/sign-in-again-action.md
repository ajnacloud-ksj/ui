---
"@ajnacloud/ui": minor
---

ScopedMembers, ScopeMembersScreen, RoleBuilder and OrgSettingsScreen take an optional `onSignInAgain`. When the host gives it, the step-up banner ("Sign in again to …") shows a "Sign in again" button that calls it, so the person can sign in again and come back to the page. Without it, the banner has no button, as before.
