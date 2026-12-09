---
"@ajnacloud/ui": patch
---

Members screen: each scope's /me is read once per page load. A host passes the answers it already read (`knownMe`); an invite re-reads only the members; an accept, role change, suspend or remove re-reads the caller's own /me in that scope.
