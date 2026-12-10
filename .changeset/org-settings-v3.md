---
"@ajnacloud/ui": minor
---

OrgSettingsScreen follows the approved v3 board. It has a page title ("Settings of <org>") and the tabs Settings and Activity. The fields are in two cards, "Name and look" and "Sign-in". Each source is named in words, and the logo is a button with its rule beside it. A save bar says which changes are not saved and offers Discard. The Activity tab reads the activity only when it opens, and shows older pages. The activity names a known setting in words ("changed the primary colour"). An unknown key keeps its raw name in the details. `OrgSettingsApi.audit` takes an optional cursor.
