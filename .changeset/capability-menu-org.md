---
"@ajnacloud/ui": patch
---

The role builder works for an org owner again. `capabilityMenu(appNs, org)` now sends `?org=<org>`, because the cockpit keys `GET /v1/apps/{app_ns}/capability-menu` by the org; without it the platform refused with 422 unknown_scope. RoleBuilder takes the org from its app scope. When the menu read fails, the screen names that read ("The app's list of capabilities could not load.") and does not say the org or app does not exist.
