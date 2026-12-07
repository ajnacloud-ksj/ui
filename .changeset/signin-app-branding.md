---
"@ajnacloud/ui": minor
---

SignInPage names the app being signed in to: the title is "Sign in to <app>" when the config carries `branding.app`, and `branding.app.logo_url` (pinned https host, like the org logo) is shown in place of the org logo, with the org's name kept as text. New optional `AuthConfig.branding.appLogoUrl`. The submit button stays "Sign in". For the dedicated sign-in address (ajna-cloud-sdk#817).
