---
"@ajnacloud/ui": patch
---

The platform's Members (`ScopedMembers` with `place={{ kind: "platform" }}`) and the platform membership's name on My Account use the contract's fixed scope id `platform` (label "Platform") and never call `GET /v1/scopes` without an org. The cockpit lists scopes only per org, so the empty-org call answered 422 `unknown_scope` and the page showed "This org or app does not exist".
