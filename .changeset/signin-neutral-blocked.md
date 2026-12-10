---
"@ajnacloud/ui": patch
---

The sign-in page follows SDK #869 (option B):

- A failed password step reads "We could not sign you in. Check your email and password, or wait a few minutes and try again." It does not mention a reset, because the same answer covers a security block. The Forgot password link stays on the page.
- A new answer code, `sign_in_blocked`, comes on a step after the password. The page shows "Sign-in was blocked for security reasons. Wait a few minutes and try again, or ask your administrator." The flow then starts again at the password.

The contract copy is synced to ajna-cloud-sdk integration-develop. It now has `continue_refusal_codes` (from SDK #813), and the contract test checks those codes as `?error=` refusals that the page names.
