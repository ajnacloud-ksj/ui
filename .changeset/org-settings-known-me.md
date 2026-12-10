---
"@ajnacloud/ui": minor
---

OrgSettingsScreen takes an optional `knownMe`, as ScopedMembers does: the /me answers (or refusals) the host already read in this page load. The first load uses the answer for its scope instead of reading /me again. A reload after a change reads /me fresh. The portal's access gate already reads the org /me, so a Settings load now reads it once, not twice (portal-ui #129). Type it with `ScopeKnownAnswer` from `@ajnacloud/ui/members`.
