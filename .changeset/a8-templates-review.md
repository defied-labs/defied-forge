---
"@defied/forge-cli": patch
---

Generated projects: the Hono/NestJS API server (Turborepo) listens on `API_PORT` (default 4000, in `.env`) instead of
`PORT`, which belongs to the web app; both load the same root `.env`. If you set `PORT` for the API in development,
rename it; in production the API still takes `PORT` when `API_PORT` is unset (Heroku, Cloud Run). Generated projects
declare Node `^22.13.0 || >=24`. Next steps and the README start Postgres with `docker compose up -d --wait db`, so
`db:migrate` no longer races its first start. Lint skips whatever `.gitignore` lists (coverage reports, local files) and
Biome accepts Tailwind v4's `@theme` and `@apply`. The README gives the Prism add command with your package manager and
the Prism CLI version that made the components, and the monorepo's `drizzle/` and `test:watch` paths; `turbo.json` no
longer has a `db:studio` task. `.env.example` states the real minimum IPv6 proxy range (/29).
