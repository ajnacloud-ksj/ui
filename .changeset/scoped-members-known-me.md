---
"@ajnacloud/ui": patch
---

ScopedMembers passes `knownMe` through to the Members screen, and a known answer may be a refusal (`{ scope, refused }`, exported as `ScopeKnownAnswer`): a host that already got a scope's /me refused in this load (an app-only person's org /me) hands that over, and the screen does not ask again.

The via-org state shows the accept hint with its Accept button, and says both steps ("1. Invite yourself with a role. 2. Press "Accept the invitation".") so it stays true after the self-invite.
