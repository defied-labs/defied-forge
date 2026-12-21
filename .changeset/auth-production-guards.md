---
"@defied/forge-cli": patch
---

Better Auth projects refuse more unsafe production settings at startup: a BETTER_AUTH_SECRET with fewer than 16 distinct characters, BETTER_AUTH_TRUSTED_ORIGINS (extra origins go in src/lib/auth.ts), IPv6 TRUSTED_PROXIES ranges wider than /29, and `next dev` with a BETTER_AUTH_URL that isn't localhost. Requests to paths that aren't Better Auth endpoints no longer add rate-limit rows, names over 100 characters and image URLs over 2048 are refused (422), OAuth tokens are stored encrypted, and rate_limit has an index on lastRequest.
