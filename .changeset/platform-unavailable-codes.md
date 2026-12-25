---
"@ajnacloud/ui": patch
---

Name the platform's "unavailable" answers on the platform screens. Before this change, they showed "The platform gave an answer this page does not know".

- Org settings: a 503 `membership_unavailable` on any settings call (read, save, logo upload) now says "The settings are not available right now. Try again in a few minutes."
- Org settings: a 503 `branding_unavailable` (or the earlier name `logo_upload_unavailable`) on the logo upload now says "Logos cannot be uploaded on this platform yet."
- Members and roles: a 503 `membership_unavailable` now says "Members and roles are not available right now. Try again in a few minutes."
- My account: a 503 `membership_unavailable` on the membership names read now says "This is not available right now. Try again in a few minutes."
