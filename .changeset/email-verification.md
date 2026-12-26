---
"@defied/forge-cli": minor
---

Better Auth projects verify email addresses: an email and password account signs in only after opening the link sent at sign-up (the link verifies, then lands on `/sign-in?verified=1`). Sign-up now answers the same for an email that already has an account, so it no longer tells who is registered.

- Emails go through Resend when `RESEND_API_KEY` and `EMAIL_FROM` are set (a plain HTTPS request, no SDK), and to the server log otherwise, also in production, with a warning at startup. With `RESEND_API_KEY` set, a missing or malformed `EMAIL_FROM` stops the server in production.
- Sending runs after the response and never fails the request, so a sign-up can't be timed or made to fail differently for an existing account.
- Whoever asks, one address gets at most 3 verification links and the app sends at most 30 per 10 minutes, a few at a time (counters in the `rate_limit` table): rotating IPs can't turn sign-up or resend into a mail cannon.
- Resending a link (`useResendVerification`, `POST /api/auth/send-verification-email`) is limited to 3 per 10 minutes per client IP.
- After a sign-up, or a sign-in refused because the email isn't verified yet, the form gives way to a panel that says to check the inbox; after a refused sign-in it also sends a new link (Prism and shadcn/ui). The sign-in page says whether the link worked, expired or isn't valid.
