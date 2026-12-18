---
"@defied/forge-cli": patch
---

Better Auth: sign-in rate limiting can no longer be bypassed with a fake `x-forwarded-for`. Before, with nothing configured, Better Auth took the client IP from `x-forwarded-for`, which any client can send when no proxy sets it: a new fake IP on every request and sign-in was never limited.

- In production the server refuses to start (`src/instrumentation.ts`) until `BETTER_AUTH_URL` is set (`https://`, `http://` only for localhost: over HTTP the session cookie loses `Secure`), `BETTER_AUTH_SECRET` has at least 32 non-blank characters and isn't Better Auth's public default (`BETTER_AUTH_SECRETS`, which Better Auth would prefer, is refused), and `AUTH_IP_HEADER` (header names) or `TRUSTED_PROXIES` (IPs and CIDR ranges) says where the client IP comes from. Blank or invalid values are refused too: Better Auth would quietly fall back to `x-forwarded-for`.
- `TRUSTED_PROXIES` is checked with Better Auth's own parser (`@better-auth/core`, pinned to the `better-auth` version), so an entry Better Auth would skip can't pass, and ranges wider than `/8` (IPv4) or `/32` (IPv6) are refused: they hold addresses anyone can rent, which could then pick their own client IP. `AUTH_IP_HEADER=forwarded` is refused (Better Auth can't read its `for=` format).
- Before, a server started with `NODE_ENV=staging` and no secret signed sessions with Better Auth's public default secret.
- Origin/CSRF checks and the `callbackURL` allow-list stay on in production builds: Better Auth turned them off when the server started with `TEST` set (even `TEST=0`) or `NODE_ENV=test`.
- One sign-in limit per IPv6 `/48` instead of `/64`: one customer's `/48` was 65,536 separate limits.
- Rate limiting is on in every production build, whatever `NODE_ENV` says when the server starts (before, `NODE_ENV=staging next start` turned it off).
- The README's "Deploying" section says which setting matches which proxy or CDN, and how a missing proxy hop makes every visitor share one limit.
- The local `.env` says `AUTH_IP_HEADER=x-forwarded-for`, so `pnpm start` and `docker compose up` keep working on your machine; `.env.example` leaves both empty.
- `docker compose` publishes the app and the API on 127.0.0.1 only, like the database: it is a local stack, not a deployment.
