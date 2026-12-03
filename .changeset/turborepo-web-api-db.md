---
"@defied/forge-cli": minor
---

Turborepo projects now connect their apps: the database is a shared package (`packages/db`, `@repo/db`) that both
the web app and the API server use, the web app calls the API through `API_URL` and shows its status, and the API's
`/health` checks the database. One `.env` at the repository root serves every app. In Docker, the API service reaches
the database by name and the web app reaches the API as `http://api:4000`.
