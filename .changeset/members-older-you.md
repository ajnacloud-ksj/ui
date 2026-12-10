---
"@ajnacloud/ui": minor
---

Members Activity: "Show older activity" reads the audit's next page (the `next` cursor) and adds it below; a failed read says so, and the button tries again. A person in an activity sentence is named the same way for the actor and the target: the list's name, then the entry's `actor_name`/`target_name`, then an email. The caller's own row says "(you)" when `/me` gives the caller's `sub` (Me gains `sub`; AuditEntry gains `actor_name` and `target_name`).
