---
"@defied/forge-cli": patch
---

Better Auth projects, `dev`:

- The dev server no longer inspects each auth request or takes over the second loopback address. Two protections stay: `dev` listens on this machine only (`next dev -H localhost`), and it refuses to start when `BETTER_AUTH_URL` isn't on localhost.
- So `next dev -H <address>` now starts, and a tunnel pointed at the dev server is no longer refused. Don't use one: rate limiting is off under `dev`.
- The README says how to sign in from a phone, Codespaces or a remote machine. It also corrects the command that opens the dev server from a phone: with `-H 0.0.0.0`, which it suggested before, Next.js 16 blocks part of the page and its buttons do nothing.
