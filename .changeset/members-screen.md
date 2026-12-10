---
"@ajnacloud/ui": minor
---

The Members screen follows the approved v2 boards. ScopedMembers shows a page title ("Members of <org or app>"), with the host's `breadcrumb` and `media`. It has the tabs Members and Activity; the activity is read when its tab opens. It has search, Role and Status filters, and on the organisation's page an App filter that shows one scope at a time. Each person's actions are in one menu. On a phone, the rows are cards and the filters open in a sheet. ActivityLog rows are a fixed grid, with an icon per kind of change (ActivityIcon), the place as a badge with a dot, and a "When" row in the details. Membership gains `name` and `added`; AuditEntry gains `actor_email` and `target_email`; ScopeEntry gains `offers`. `invite_expires_at` is a number (epoch seconds), as the cockpit contract says.
