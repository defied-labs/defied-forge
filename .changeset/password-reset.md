---
"@defied/forge-cli": minor
---

Better Auth projects have a password reset (Prism and shadcn/ui): "Forgot your password?" on the sign-in page mails a link to choose a new one.

- The link works once, for an hour. The new password signs the user out on every device, ends any other reset link they were sent, and marks the address verified, so an owner can take back an account someone else registered with their address.
- The page answers the same for an address without an account, and allows 3 requests per 10 minutes per client IP. One address gets at most 3 reset links per 10 minutes, counted apart from verification links, so nobody can block a reset by asking for those.
- Reset tokens are stored hashed: a database dump doesn't hand out working links.
- Without `RESEND_API_KEY`, a deployed app doesn't write reset links to its log and sends nothing.
