---
"@ajnacloud/ui": patch
---

The scope clients know the cockpit's new 403 `scope_not_open`. A gated route answers it when the caller holds no active grant in the scope: an app with no active install, or a non-member. Members, Roles and the app pages show "This org or app does not exist, or you cannot open it.", and Org settings shows "This org does not exist, or you cannot open it.". Before, it would have shown "The platform gave an answer this page does not know". `/me` never answers it: it stays 404 `not_member`, so an org admin still reaches an app's members through the org. A test reads the cockpit's fixture from the real handler (byte copy, `contract/scope_not_open_contract.json`).
