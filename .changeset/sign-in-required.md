---
"@ajnacloud/ui": minor
---

The shared platform clients (`./account`, `./members` scope API, `./org-settings`, `./people`) name a 401 `SIGN_IN_REQUIRED` (SDK 4.10.0: a call with no credential): the new client code `sign_in_required` reads "Your sign-in has ended. Sign in again." (`SIGN_IN_ENDED_MESSAGE`). Only that exact code on a 401 matches; any other unknown answer keeps "Unexpected answer from the platform (CODE)."
