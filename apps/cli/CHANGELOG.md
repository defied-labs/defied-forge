# @defied/forge-cli

## 0.1.7

### Patch Changes

- 13a9167: Better Auth projects: Google sign-in uses the redirect flow only (posting a Google ID token to /sign-in/social is refused: it skips the state and PKCE checks), and the provider's ID token is never stored (Better Auth doesn't encrypt it). Names and image URLs from GitHub or Google are capped like sign-up's (name cut to 100 characters, an image URL over 2048 dropped). The rate limiter writes no counter row for made-up OAuth callbacks, callbacks of providers that are off or reset-link tokens; any other endpoint with a path parameter (from a plugin) and any request outside /api/auth keep their limit instead of going unlimited.

## 0.1.6

### Patch Changes

- 6edda20: Security: `forge create` and `forge generate` no longer run programs that a cloned repository controls.

  - git and the package manager are found on PATH only and started by absolute path. On Windows, a `git.exe` or `git.com` in the folder forge runs in was used before PATH. PATH folders inside that folder or the new project, and any `node_modules` folder (`npx`, `pnpm dlx` and `bunx` put `node_modules/.bin` first on PATH), are skipped on every OS.
  - On Windows, programs started by forge or by its dependencies no longer look in their own current folder.
  - `--install` skips the install, with a message, when a `package.json` or `pnpm-workspace.yaml` sits above the new project: the package manager could make that folder the workspace root and run its scripts.

## 0.1.5

### Patch Changes

- c8d910b: Better Auth projects refuse more unsafe production settings at startup: a BETTER_AUTH_SECRET with fewer than 16 distinct characters, BETTER_AUTH_TRUSTED_ORIGINS (extra origins go in src/lib/auth.ts), IPv6 TRUSTED_PROXIES ranges wider than /29, and `next dev` with a BETTER_AUTH_URL that isn't localhost. Requests to paths that aren't Better Auth endpoints no longer add rate-limit rows, names over 100 characters and image URLs over 2048 are refused (422), OAuth tokens are stored encrypted, and rate_limit has an index on lastRequest.
- c8d910b: The local .env the CLI writes (it holds the auth secret) is readable by its owner only (0600) on macOS and Linux.
- c8d910b: Postgres projects connect as an `app` role that owns the database but is not a superuser (created by Docker Compose's init script). `db:studio` is gone: drizzle-kit studio accepts SQL from any website you visit while it runs.
- c8d910b: THIRD_PARTY_LICENSES.md now also credits the shadcn/ui and Defied Prism sources embedded in the CLI's templates, and the release refuses any bundled package whose licence isn't MIT, ISC, BSD or Apache-2.0 (it used to print "UNKNOWN"). Bundled packages are pinned to exact versions, and the published package is the one the build job hashed.
- c8d910b: Generated apps send X-Content-Type-Options, X-Frame-Options, a frame-ancestors CSP, Referrer-Policy and (in production) HSTS, and no X-Powered-By (Next.js and the NestJS API). The README says the proxy must be the only way to reach the app, and how to bind it to 127.0.0.1.
- c8d910b: With Vitest and Better Auth, projects ship src/lib/auth-env.test.ts, which tests the checks that stop a production server from starting with unsafe auth settings.

## 0.1.4

### Patch Changes

- a57cf6d: Better Auth: the sign-in and sign-up forms use `method="post"`. Submitted before the page's JavaScript loaded, they used to send the email and password in the URL (`GET /sign-in?email=…&password=…`), where browser history and proxy logs keep them.
- a57cf6d: The CLI now declares Node.js `>=22.12.0` (what its `commander` dependency requires; npm now warns on earlier Node 22 releases, which commander doesn't support), and loads `@defied/prism-tokens` 0.4.1, the version its terminal theme is built and tested with (it shipped 0.2.0).
- a57cf6d: Better Auth: code that imports `src/lib/auth.ts` outside Next (a `tsx` script, your own tests) with `NODE_ENV=development` is no longer mistaken for a development build: the check now also requires `NEXT_RUNTIME`, which Next defines in every server bundle. `next build --debug-prerender` served by `next start` is still refused.
- 3c3544e: Generated projects set `agentRules: false` in `next.config.ts`: `next dev` no longer writes an `AGENTS.md` into the project when it detects an AI coding agent.
- a57cf6d: Docker: the Postgres healthcheck in `compose.yaml` checks over TCP. On the first `docker compose up` the image initialises the database with a server that listens on the socket only and then restarts it; the socket check could pass during that phase and start the migrate step against a server about to stop.
- 3c3544e: Prism (`--ui prism`): components from Defied Prism 0.5.1 (prism-core 0.5.1, prism-react 0.4.1, prism-tokens 0.4.1). Toasts fit narrow screens: at 320px they used to run 48px off-screen with the close button out of reach. Prism's default primary color is now teal instead of violet.
- a57cf6d: The CLI now ships with its runtime dependencies (Ink, React, @inkjs/ui, commander, zod, Prism tokens) bundled into `dist/`: `npx @defied/forge-cli` installs nothing else and runs exactly the versions it was tested with, whatever the package manager (npm, pnpm, yarn, bun). Publishing runs no lifecycle scripts (`npm publish --ignore-scripts`) and refuses a staged package whose manifest, file list, README or LICENSE differs from what the release checkout stages, or that declares any dependencies. The package includes `THIRD_PARTY_LICENSES.md` with the licence of every bundled package.
- 3c3544e: Better Auth: `next start` refuses to serve a development build (`next build --debug-prerender`, or `experimental.allowDevelopmentBuild`), whose code has rate limiting, origin checks and the production auth checks off. To debug one on your machine, start it with `ALLOW_DEVELOPMENT_BUILD=1` on the command line and `BETTER_AUTH_URL` on `http://localhost`: it counts only there, so a value left in a `.env` can't open a development build on a server. `next dev` and normal builds are unchanged.
- a57cf6d: Release: the job that builds the published package no longer restores the shared pnpm cache, so a cache written by another workflow can't reach the tarball that is published with provenance.
- a57cf6d: Wizard: a second Enter on the project name step (pressed while the folder check was still running) no longer skips the next question and fails at the end with an `--layout` error you never typed.
- a57cf6d: Better Auth: in production, `AUTH_IP_HEADER=x-forwarded-for` (alone or as a fallback) now also needs `TRUSTED_PROXIES`, unless `BETTER_AUTH_URL` is on localhost. Without it any client could send a new `x-forwarded-for` on every request and never be rate limited (proxies such as nginx append to the client's value). The local `.env`, `pnpm start` and `docker compose up` on your machine are unchanged; on a server, set `TRUSTED_PROXIES` or a header your proxy sets to one address (`x-real-ip`, `cf-connecting-ip`).

## 0.1.3

### Patch Changes

- a411dc9: Better Auth: in development, GitHub/Google sign-in comes back to the port the dev server runs on (`dev --port 3101`, or 3000 taken), not to `BETTER_AUTH_URL`'s port. Only while `BETTER_AUTH_URL` is unset or still the `http://localhost:3000` the CLI wrote: a value you changed (port forwarding, `https://localhost`, a tunnel) is used as written. When the port differs, the dev server prints the callback URLs to allow in each provider's settings. Production builds still use `BETTER_AUTH_URL` only.
- a411dc9: shadcn/ui: `toast.warning` and `toast.info` text reaches WCAG AA in light mode (sonner's rich colors ship 3.07:1 and 4.35:1), like error and success already did.

## 0.1.2

### Patch Changes

- 05ddc39: Better Auth: sign-in rate limiting can no longer be bypassed with a fake `x-forwarded-for`. Before, with nothing configured, Better Auth took the client IP from `x-forwarded-for`, which any client can send when no proxy sets it: a new fake IP on every request and sign-in was never limited.

  - In production the server refuses to start (`src/instrumentation.ts`) until `BETTER_AUTH_URL` is set (`https://`, `http://` only for localhost: over HTTP the session cookie loses `Secure`), `BETTER_AUTH_SECRET` has at least 32 non-blank characters and isn't Better Auth's public default (`BETTER_AUTH_SECRETS`, which Better Auth would prefer, is refused), and `AUTH_IP_HEADER` (header names) or `TRUSTED_PROXIES` (IPs and CIDR ranges) says where the client IP comes from. Blank or invalid values are refused too: Better Auth would quietly fall back to `x-forwarded-for`.
  - `TRUSTED_PROXIES` is checked with Better Auth's own parser (`@better-auth/core`, pinned to the `better-auth` version), so an entry Better Auth would skip can't pass, and ranges wider than `/8` (IPv4) or `/32` (IPv6) are refused: they hold addresses anyone can rent, which could then pick their own client IP. `AUTH_IP_HEADER=forwarded` is refused (Better Auth can't read its `for=` format).
  - Before, a server started with `NODE_ENV=staging` and no secret signed sessions with Better Auth's public default secret.
  - Origin/CSRF checks and the `callbackURL` allow-list stay on in production builds: Better Auth turned them off when the server started with `TEST` set (even `TEST=0`) or `NODE_ENV=test`.
  - One sign-in limit per IPv6 `/48` instead of `/64`: one customer's `/48` was 65,536 separate limits.
  - Rate limiting is on in every production build, whatever `NODE_ENV` says when the server starts (before, `NODE_ENV=staging next start` turned it off).
  - The README's "Deploying" section says which setting matches which proxy or CDN, and how a missing proxy hop makes every visitor share one limit.
  - The local `.env` says `AUTH_IP_HEADER=x-forwarded-for`, so `pnpm start` and `docker compose up` keep working on your machine; `.env.example` leaves both empty.
  - `docker compose` publishes the app and the API on 127.0.0.1 only, like the database: it is a local stack, not a deployment.

## 0.1.1

### Patch Changes

- 6857520: Auth layout: the sign-in/up form footer is stacked (button, then the link to the other form), so the spinner no longer reflows it and moves the card. The signed-in row wraps and breaks long emails instead of overflowing on narrow screens. shadcn/ui: toasts use sonner's `richColors` (an error toast looks like one), busy buttons no longer change colour on hover, and Sign out is `type="button"`.
- 6857520: GitHub Actions: the generated `ci.yml` pins every action to a commit SHA (with its version in a comment) and moves to the current majors: checkout v7, setup-node v7, pnpm/action-setup v6, setup-bun v2.2. setup-node's automatic cache is off, so the first CI run of a project created without `--install` (no lockfile yet) no longer fails.
- 6857520: Better Auth: in development, sign-in works on the port `next dev` is actually serving on (`dev --port 3101`, or the port Next picks when 3000 is taken), not only on the one in `BETTER_AUTH_URL`. Other origins, including other localhost ports, are still refused, and production trusts only `BETTER_AUTH_URL`. OAuth providers still redirect back to `BETTER_AUTH_URL`: set it to the port you use for GitHub/Google sign-in.
- 6857520: Auth form: the button you pressed shows a spinner and stays focusable (`aria-busy`) instead of being disabled, so keyboard focus no longer drops to the page; the other buttons are disabled meanwhile. One request at a time: a second submit, or Enter during a GitHub/Google redirect, is ignored, and after a successful sign-in the form stays busy until the page changes. Prism and shadcn/ui.
- 6857520: shadcn/ui: `src/hooks/use-mobile.ts`, written by `shadcn add sidebar`, is excluded from lint and format like the other shadcn files. Your own hooks in `src/hooks` are still checked.
- 6857520: Sign out: a failed sign-out (offline, or refused by the server) now shows an error toast instead of failing silently or throwing an unhandled error.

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
- 3c0d329: New `--ui` option (wizard step "UI library"): `prism` (Defied Prism, the default) or `shadcn` (shadcn/ui on Radix,
  from the pinned shadcn CLI). Both draw the same pages: home, sign-in and sign-up, the session and the API status.
  shadcn projects follow the system's light or dark theme. Each linter skips the files your UI library's CLI writes, so
  `shadcn add` or `prism sync` never fail `lint`. `forge.json` gains an optional `ui` field; files without it mean
  `prism`, so existing projects are unchanged.

  Sign-in and sign-up no longer stay disabled after a network error: the form shows the error and can be submitted again.

- 6c5c581: Turborepo projects now connect their apps: the database is a shared package (`packages/db`, `@repo/db`) that both
  the web app and the API server use, the web app calls the API through `API_URL` and shows its status, and the API's
  `/health` checks the database. One `.env` at the repository root serves every app. In Docker, the API service reaches
  the database by name and the web app reaches the API as `http://api:4000`.
- 0104946: The wizard is animated: the banner is typed in, every answer joins a list above the current step, Docker is
  gift-wrapped while selected and shipped when you press Enter, and choosing git draws the first commit graph. A spinner
  shows while the project is written and the repository initialized. Animations run only in a terminal, and nothing
  moves for screen readers.
- 5821927: The wizard can go back: press ← to return to the previous step, including from the final recap. Later answers are
  asked again (they may depend on the one you change), and your earlier choices are kept as the starting point.

### Patch Changes

- 5223699: A project name that cannot be used (its folder already exists and is not empty, or the name is not valid on every
  OS) is reported as soon as it is known: at the name step, or before the first question when it is passed on the
  command line. It used to surface only after the whole wizard.
