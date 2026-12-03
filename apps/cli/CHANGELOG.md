# @defied/forge-cli

## 0.1.0

### Minor Changes

- a72d43e: First public release. `forge create` generates a Next.js application from a menu of options proven to work together:
  single app or Turborepo; Next.js route handlers, Hono or NestJS; Postgres or SQLite through Drizzle; Better Auth
  (email and password); Docker, GitHub Actions and Vitest; Biome or ESLint + Prettier; pnpm, npm or bun.
  `forge generate` rebuilds a project from its `forge.json` (format version 1).
- 704ff91: Generated projects create their tables with migrations from the first run. The initial migration ships in `drizzle/`
  (Better Auth's tables; an empty journal without auth), the first next step is `db:migrate` instead of `db:push`, and
  compose's `migrate` service applies migrations before the app starts instead of `db:push --force`. `db:push` stays for
  prototyping on a throwaway database. Better Auth now keeps its rate-limit counters in the database (`rate_limit` table),
  so limits survive restarts and hold across instances.
- 704ff91: Better Auth projects can sign in with GitHub and Google. Both providers are wired in and stay off until their client
  ID and secret are set in `.env` (`GITHUB_CLIENT_ID`/`GITHUB_CLIENT_SECRET`, `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET`);
  the sign-in and sign-up pages then show a "Continue with" button for each configured provider. Without them the app
  works exactly as before, with email and password. The README explains how to create the OAuth apps.
- 6c5c581: Turborepo projects now connect their apps: the database is a shared package (`packages/db`, `@repo/db`) that both
  the web app and the API server use, the web app calls the API through `API_URL` and shows its status, and the API's
  `/health` checks the database. One `.env` at the repository root serves every app. In Docker, the API service reaches
  the database by name and the web app reaches the API as `http://api:4000`.
- 5821927: The wizard can go back: press ← to return to the previous step, including from the final recap. Later answers are
  asked again (they may depend on the one you change), and your earlier choices are kept as the starting point.
