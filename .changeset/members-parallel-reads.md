---
"@ajnacloud/ui": minor
---

ScopedMembers starts the members and roles reads beside its own `/me` read when the host's answer (`knownMe`) already shows that the caller may read the list: on an app's page, the host's org answer of an org admin or owner. Otherwise `/me` comes first, so a caller who may not read the list never causes a list read. Add `orgScopeFor(org)`, the one scope id a host may build (the org's own), and `sameOrgScope(built, scopes)` (`"same"`, `"other"` or `"none"`), which the host uses to check the built id against the API's list.
