---
"@ajnacloud/ui": minor
---

SignInPage names an app-level refusal at the continue (`?error=NOT_A_MEMBER` or `?error=MEMBERSHIP_SUSPENDED`): new `refusal`, `appsHref` and `accountHref` props and the `refusalFromError` helper (exact literals only). The view shows no form, offers the host's apps and account pages, and carries `data-testid="signin-refusal"` with `data-code`.
