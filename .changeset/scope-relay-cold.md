---
"@ajnacloud/ui": patch
---

The scoped Members screen on a cold cockpit (the portal's relay answers 502 `scope_relay_unreachable` after 10 s; the change itself may have been done):

- A read (scopes, /me, members, roles, audit, role versions, capability menu) that gets `scope_relay_unreachable` or no answer is tried ONE more time after 1 s. Any other answer, and every change, is never tried again.
- The first load says "Still loading…" after 8 s.
- A change (invite, accept, role change, suspend, resume, remove) whose answer was slow says "This took longer than expected. Check the list below before you try again." and the list is read again. Accept reads again too: a person who pressed Accept ends accepted, or with that sentence and the true state.
- A failed read after an accept keeps "You are now a member"; a late answer of an earlier read never replaces a newer one.
- The relay's codes (`scope_relay_unreachable`, `scope_relay_unavailable`, `scope_relay_bad_answer`) are known codes with plain sentences. No platform screen (Members, Org settings, People, My account) shows a raw code in its text any more: an off-contract answer reads "The platform gave an answer this page does not know. Try again in a few minutes."; the code is on the banner's `data-error-code` attribute and in one console line.
