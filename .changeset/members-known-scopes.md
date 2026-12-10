---
"@ajnacloud/ui": patch
---

ScopedMembers takes `knownScopes`: the `GET /v1/scopes?org=` answer the host already read. The screen then does not read the list again (one read per page load, about 1.4 s less per Members view). Without it, or for another org, the screen reads the list once, as before.
