---
"@defied/forge-cli": patch
---

Better Auth projects, emails:

- A flood of sign-ups can no longer stop password resets. The limit on what the app mails (30 emails per 10 minutes) was one for all emails, so 30 sign-ups were enough. It now counts verification links only; reset links keep their limits per address and per IP (3 per 10 minutes).
- One client IP can sign up 5 times per 10 minutes. It was 3 per 10 seconds. If many of your users share an IP, raise it in `customRules` in `src/lib/auth.ts`.
- A deployed app without `RESEND_API_KEY` no longer writes verification links to its log, as already for reset links: it sends nothing. At startup it warns that nobody can verify an address, so nobody who signs up with a password can sign in. On localhost the links are still printed.
