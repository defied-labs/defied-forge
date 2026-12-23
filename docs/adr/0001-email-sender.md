# ADR 0001: Email sender in generated Better Auth projects

Status: accepted (23/12/2026)

- **Interface:** `sendEmail({ to, subject, html, text })` in `src/lib/email/send-email.ts`. It never throws: a failed send is logged (without the link) and the request carries on. Auth code only builds messages (`verification-email.ts`) and calls `sendEmail`.
- **Adapters, picked from the environment on each send:** `resend` when `RESEND_API_KEY` is set (one `fetch` POST to `https://api.resend.com/emails`, 10 s timeout, from `EMAIL_FROM`; no SDK dependency), otherwise `console` (prints the message, link included, to the server log). A future `defied` adapter is one more branch in `emailSender()`.
- **Verification is required** before an email/password account can sign in (`requireEmailVerification: true`). Better Auth then answers a sign-up for an existing email exactly like a new one, so sign-up no longer tells who is registered. Neither a sign-up nor the link signs in: the link verifies and lands on `/sign-in?verified=1` (a link that signed in would let anyone sign a victim into the attacker's account by sending them the attacker's own link).
- **Sending runs after the response** (Next's `after()`), so neither the sign-up nor the resend answer waits on, or can be timed against, the mail provider.
- **Production without `RESEND_API_KEY`:** starts, with the console adapter and a warning at startup (anyone who reads the logs can use the links). With `RESEND_API_KEY` set, a missing or malformed `EMAIL_FROM` stops the server, like the other production checks.
- **Limits whoever asks** (IPs are cheap to rotate): one address gets at most 3 emails and the app sends at most 30 per 10 minutes, at most 5 at once with 100 waiting (`email-limits.ts`; counters in Better Auth's `rate_limit` table, addresses hashed). A skipped email answers like a sent one.
- **Resend button:** `POST /api/auth/send-verification-email`, at most 3 per 10 minutes per client IP. Signing in while unverified only answers 403 (no email: `sendOnSignIn` off).
