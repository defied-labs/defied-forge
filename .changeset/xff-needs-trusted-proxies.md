---
"@defied/forge-cli": patch
---

Better Auth: in production, `AUTH_IP_HEADER=x-forwarded-for` (alone or as a fallback) now also needs `TRUSTED_PROXIES`, unless `BETTER_AUTH_URL` is on localhost. Without it any client could send a new `x-forwarded-for` on every request and never be rate limited (proxies such as nginx append to the client's value). The local `.env`, `pnpm start` and `docker compose up` on your machine are unchanged; on a server, set `TRUSTED_PROXIES` or a header your proxy sets to one address (`x-real-ip`, `cf-connecting-ip`).
