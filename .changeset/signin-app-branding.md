---
"@ajnacloud/ui": minor
---

SignInPage names the app being signed in to: the title is "Sign in to <app>" when the config carries `branding.app`, and `branding.app.logo_url` (pinned https host, like the org logo) is shown in place of the org logo, with the org's name kept as text. New optional `AuthConfig.branding.appLogoUrl`. The submit button stays "Sign in". For the dedicated sign-in address (ajna-cloud-sdk#817).

The sign-in machine sends the pending request (`request`) on every step, forgot and forgot/confirm included (the dedicated sign-in host takes the door from it; other hosts ignore it), and knows the sign-in host's `request_required`, `door_unknown` and `flow_mismatch` codes ("start again from the app"). The contract copy is updated to the SDK's.
