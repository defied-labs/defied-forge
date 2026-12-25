---
"@defied/forge-cli": patch
---

Generated projects: `dev` runs `next dev -H localhost`, so the dev server (rate limiting and auth checks off) isn't
reachable from the network; the README says how to open it from a phone. A separate API server (Hono, NestJS) listens
on 127.0.0.1 unless `NODE_ENV` is production. With auth, under `next dev`: the auth routes refuse requests that didn't
come from this machine (another Host, forwarding or proxy headers), `BETTER_AUTH_TRUSTED_ORIGINS` is refused, the base
URL guard checks every variable Better Auth reads, not only `BETTER_AUTH_URL`, the dev server stops unless it listens
on loopback only (`-H 0.0.0.0` and plain `next dev` are refused), and it takes the loopback address it isn't on
(127.0.0.1 or ::1) and forwards it, or stops when another process holds it. A production
`BETTER_AUTH_SECRET` with any whitespace is refused. With Docker, compose's Postgres superuser gets a random password
from `.env` instead of `postgres` (blank inside the app and API containers), and `.env` sets a `COMPOSE_PROJECT_NAME`
unique to each copy, so two copies of a project don't share containers or the database volume. Values only for this
machine stay out of `.env.example`. `forge generate` shows control, bidi, zero-width and tag characters from a
`forge.json` as escapes instead of sending them to the terminal.
