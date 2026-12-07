---
"@ajnacloud/ui": minor
---

New subpath `@ajnacloud/ui/capabilities`: `hasCapability(capabilities, capability)` and `forbiddenMessage(capability, appSubjects?)`, one copy for every app (ui#51). `forbiddenMessage` takes any value from the server, never shows server text, and keeps the platform wording for the platform capabilities (`PLATFORM_CAPABILITY_SUBJECTS`).
