# @defied/forge-cli

## 0.2.1

### Patch Changes

- ddeab97: Better Auth projects, three fixes around email addresses:

  - A GitHub or Google account whose email isn't verified there no longer gets an account in the app. Anyone could hold your address that way, and their GitHub sign-in still opened the account after you took it back with a password reset. Accounts that already exist keep signing in, so in a deployed app look for two kinds of users: those with `email_verified` false and a GitHub or Google account, and those whose GitHub or Google account is older than their password (`created_at` in `account`). The second kind are mostly people who added a password with a reset, but it is also what an account taken back from someone else looks like. If you added other providers, check that they say when an email is verified: those that never do get no new users.
  - A password reset link always opens `/reset-password`. Whoever asked for the link could choose another page or an error page, and three such requests every 10 minutes left the owner of an address without a link that worked.
  - The limit of 30 verification emails is for each 10-minute window. It counted every email since the last 10-minute pause, so an app with steady sign-ups stopped sending verification links for a while after 30 of them.

- ffe3aa8: Generated ignore files no longer hide your own files. `.gitignore` skips `dist`, `out` and `coverage` only where a build or a test run writes them, so a page at `src/app/out` is committed; `.dockerignore` does the same for `dist`. Biome and Prettier skip the UI library's files only in the web app, so `apps/api/src/lib/utils.ts` is checked.
- 59a048a: Better Auth projects, `dev`:

  - The dev server no longer inspects each auth request or takes over the second loopback address. Two protections stay: `dev` listens on this machine only (`next dev -H localhost`), and it refuses to start when `BETTER_AUTH_URL` isn't on localhost.
  - So `next dev -H <address>` now starts, and a tunnel pointed at the dev server is no longer refused. Don't use one: rate limiting is off under `dev`.
  - The README says how to sign in from a phone, Codespaces or a remote machine. It also corrects the command that opens the dev server from a phone: with `-H 0.0.0.0`, which it suggested before, Next.js 16 blocks part of the page and its buttons do nothing.

- fb09b54: Better Auth projects, emails:

  - A flood of sign-ups can no longer stop password resets. The limit on what the app mails (30 emails per 10 minutes) was one for all emails, so 30 sign-ups were enough. It now counts verification links only; reset links keep their limits per address and per IP (3 per 10 minutes).
  - One client IP can sign up 5 times per 10 minutes. It was 3 per 10 seconds. If many of your users share an IP, raise it in `customRules` in `src/lib/auth.ts`.
  - A deployed app without `RESEND_API_KEY` no longer writes verification links to its log, as already for reset links: it sends nothing. At startup it warns that nobody can verify an address, so nobody who signs up with a password can sign in. On localhost the links are still printed.

- c830dbe: `forge generate` says when another version of Forge wrote `forge.json`: some files may differ from the original project. It generates the project anyway. A file with a newer format version is still refused, and the message now says to update Forge.

  `forge.json` may have a `$schema` key, so editors can check it against the published JSON Schema. That schema no longer lists `ui` as required: the CLI never did.

- 9773589: Better Auth projects: the dev server refuses auth requests from other websites also when `TEST` is set in its environment, as it is when Vitest starts it. Better Auth turns that check off there by default. Production builds already refused them.
- 71f154d: Fixes for `git` and `--install` after a project is written:

  - Run from the home folder, `forge create` finds npm, pnpm, bun, volta and nvm installs below it again, and from a drive's root (`C:\`, `/`) it finds git and the package manager. 0.2.0 ignored every PATH entry below the folder it ran in. A `git` or package manager in that folder itself, in the new project, or in a `node_modules` below or above them still never runs.
  - A project path too long for Windows to start a program in is reported as that, not as "pnpm was not found" or "git was not found".
  - `--install` is no longer skipped because of a plain `package.json` in a folder above the project: only below a workspace root (`workspaces` in `package.json`, or `pnpm-workspace.yaml`).
  - On Windows, a git hook that runs past the time limit is stopped together with the shell programs it is running, such as `sleep` or `npx`. Before, those kept running.
  - On Windows, `--install` in a network folder (`\\server\share`) with a package manager that is a `.cmd` file (npm, pnpm) says it can't run there. It ran the install in `C:\Windows` before, and could report success.

- 4b026ef: Better Auth projects: a profile update whose name or image isn't text is refused with a 422. It used to reach the database and answer with a server error.
- 4b026ef: Projects with Postgres and Docker give the database role the app uses a random password of its own (it was `app`). `.env.example` now lists both database passwords, empty, so whoever clones the project knows what to fill in before `docker compose up`.
- 4b026ef: The generated README describes the project you chose: paths under `apps/web` in a monorepo, and the API server, the database, the Docker services, the CI steps and the tests only when the project has them. AGENTS.md says when CI runs (pushes to `main` and pull requests), and `.gitignore` covers `coverage/`.
- 8312092: Better Auth projects, account takeover fixed: someone could register your email address with a password of their own and wait. As soon as you opened the verification email, their password signed in to a verified account in your name.

  - The emailed link now opens the sign-in page, and the address is verified only when that account's password is entered there. Better Auth's `/verify-email` endpoint, which needs only the link, is off.
  - An account nobody verified is deleted after 24 hours, so its address can sign up again, or sign in with GitHub or Google. Accounts with a session or a GitHub/Google sign-in are never deleted.

  Projects you already created don't change by themselves. In one created with 0.2.0, a password reset takes such an account back until you copy the change over. In one created with 0.1.x, where emails aren't verified at all, don't copy the deletion (`unverified-accounts.ts`) unless you first mark your existing users as verified: it would delete them.

## 0.2.0

### Minor Changes

- 4e65eb5: New addon `agent-rules` (on by default): generated projects get an `AGENTS.md` for AI coding agents (Codex, Cursor,
  Copilot, and Claude Code through a `CLAUDE.md` that imports it). It is written for the chosen stack: the package
  manager's commands, where the app, API, database and auth code live, and the rules that keep the project safe
  (migrations instead of `db:push`, the auth checks to keep, how to add UI components). Leave it out with `--addons`
  listing the others, or untick it in the wizard or the builder.
- 1cd75b3: Better Auth projects verify email addresses: an email and password account signs in only after opening the link sent at sign-up (the link verifies, then lands on `/sign-in?verified=1`). Sign-up now answers the same for an email that already has an account, so it no longer tells who is registered.

  - Emails go through Resend when `RESEND_API_KEY` and `EMAIL_FROM` are set (a plain HTTPS request, no SDK), and to the server log otherwise, also in production, with a warning at startup. With `RESEND_API_KEY` set, a missing or malformed `EMAIL_FROM` stops the server in production.
  - Sending runs after the response and never fails the request, so a sign-up can't be timed or made to fail differently for an existing account.
  - Whoever asks, one address gets at most 3 verification links and the app sends at most 30 per 10 minutes, a few at a time (counters in the `rate_limit` table): rotating IPs can't turn sign-up or resend into a mail cannon.
  - Resending a link (`useResendVerification`, `POST /api/auth/send-verification-email`) is limited to 3 per 10 minutes per client IP.
  - After a sign-up, or a sign-in refused because the email isn't verified yet, the form gives way to a panel that says to check the inbox; after a refused sign-in it also sends a new link (Prism and shadcn/ui). The sign-in page says whether the link worked, expired or isn't valid.

- 8479593: Better Auth projects have a password reset (Prism and shadcn/ui): "Forgot your password?" on the sign-in page mails a link to choose a new one.

  - The link works once, for an hour. The new password signs the user out on every device, ends any other reset link they were sent, and marks the address verified, so an owner can take back an account someone else registered with their address.
  - The page answers the same for an address without an account, and allows 3 requests per 10 minutes per client IP. One address gets at most 3 reset links per 10 minutes, counted apart from verification links, so nobody can block a reset by asking for those.
  - Reset tokens are stored hashed: a database dump doesn't hand out working links.
  - Without `RESEND_API_KEY`, a deployed app doesn't write reset links to its log and sends nothing.

### Patch Changes

- 4e65eb5: Generated projects: `dev` runs `next dev -H localhost`, so the dev server (rate limiting and auth checks off) isn't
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
- 7039e77: Generated projects with Vitest no longer ship the `site.test.ts` example (it only compared a constant with
  package.json). A Turborepo with a separate API server ships `src/lib/api.test.ts` for the web app's API client, run
  against a real local server. A stack with nothing worth testing ships no test, and `test` passes until you add one
  (`passWithNoTests`). With auth, the README says that the rate limit covers `/api/auth/*` only, so a Server Action
  calling `getAuth().api` to sign in, sign up or send an email isn't limited.
- 152f3cf: Generated projects: the Hono/NestJS API server (Turborepo) listens on `API_PORT` (default 4000, in `.env`) instead of
  `PORT`, which belongs to the web app; both load the same root `.env`. If you set `PORT` for the API in development,
  rename it; in production the API still takes `PORT` when `API_PORT` is unset (Heroku, Cloud Run). Generated projects
  declare Node `^22.13.0 || >=24`. Next steps and the README start Postgres with `docker compose up -d --wait db`, so
  `db:migrate` no longer races its first start. Lint skips whatever `.gitignore` lists (coverage reports, local files) and
  Biome accepts Tailwind v4's `@theme` and `@apply`. The README gives the Prism add command with your package manager and
  the Prism CLI version that made the components, and the monorepo's `drizzle/` and `test:watch` paths; `turbo.json` no
  longer has a `db:studio` task. `.env.example` states the real minimum IPv6 proxy range (/29).
- b091de7: `forge create` no longer waits forever on git or the package manager: each git command gets 60 seconds and the install
  10 minutes, then it is stopped, with the processes it started, and the message says what to do next (on Windows,
  programs a git hook runs through another shell script can keep running). A failed first commit shows git's own error
  (signing, a hook, a full disk); only a missing identity asks for `user.name` and `user.email`. The first commit skips
  your global `pre-commit` and `commit-msg` hooks (`--no-verify`); commit signing still applies. The branch is `main` with
  git older than 2.28 too, where creating the repository used to fail. `GIT_DIR` and similar variables no longer send the
  first commit to another repository.
- 2963b6b: `--addons` also takes a list separated by spaces. In PowerShell, pnpm installed through npm turns
  `--addons docker,vitest` into `docker vitest`, so the command the website's builder gives you failed there.
- bbf7681: Better Auth projects can no longer be made to store or log attacker-sized data:

  - Auth requests with a body over 16 KB are refused (413) before Better Auth reads them, also when the body arrives in chunks: Better Auth logs a refused callback URL in full.
  - Starting an OAuth flow (/sign-in/social, /link-social) refuses `additionalData` and bodies over 4 KB (422): Better Auth stores that request for 10 minutes, and /sign-in/social needs no account.
  - Sign-up refuses an email over 254 characters (422), like names over 100 and image URLs over 2048.
  - A session keeps at most 512 characters of the User-Agent header.
  - compose.yaml rotates the app's and the API's logs (10 MB × 3).

- bb45114: The generated GitHub Actions workflow leaves less behind for its own install and build steps: checkout runs with `persist-credentials: false` (the job's token is no longer written to `.git/config`), and with bun, `setup-bun` runs with `no-cache: true` (a dependency's install script could otherwise overwrite the cached bun binary once and run on every later CI run).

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
