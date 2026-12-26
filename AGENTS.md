# defied-forge

This file provides context about the project for AI assistants.

## Project Overview

- **Ecosystem**: Typescript

## Tech Stack

- **Runtime**: none
- **Package Manager**: pnpm

### Frontend

- Framework: next
- CSS: tailwind

### Additional Features

- Testing: vitest

## Project Structure

```
defied-forge/
├── apps/
│   ├── web/         # Site: landing, /new builder, /pricing ((site) group) + Fumadocs docs at /docs (content/docs/*.mdx)
│   ├── cli/         # @defied/forge-cli (npm bin `forge`): Ink wizard, zod config schema, tsup bundle (Node >=22.12)
├── packages/
│   ├── brand/       # Brand overrides (mint #5ad1a1) on Prism tokens: feeds web theme CSS + CLI palette
│   ├── cli-ui/      # CLI design system: Ink 8 + @inkjs/ui themed from @defied-forge/brand
│   ├── stack-config/# Single source of truth for options, rules, flags, command builder (CLI + web)
│   ├── generator/   # Pure engine: ProjectConfig + modules -> VirtualTree (slots, placeholders, package.json merge, conflicts)
│   ├── templates/   # Modules (one per option value), template files (templates/**), pinned versions catalog
│   ├── config/      # Shared tsconfig
│   ├── env/         # Typed env
```

### CLI notes

- `packages/stack-config` is the single source of truth for flags, wizard steps, defaults and compatibility rules. The CLI, the web builder and /docs all read it; `apps/cli/test/cli.e2e.test.ts` runs every builder-generated command through the real binary.
- `pnpm-workspace.yaml` `packageExtensions` gives `@inkjs/ui` and `ink-testing-library` the React/Ink peers they forget to declare; without it they load apps/web's React and Ink fails with "Invalid hook call".
- Test Ink render errors with `renderToString` (rethrows); live `render` routes them to Ink's ErrorBoundary.
- Run options (`git`, `install`, in `stack-config/src/run.ts`) are not `ProjectConfig` and never reach `forge.json`. The wizard asks them only when it runs; fully-flagged commands (the builder's) use `RUN_DEFAULTS`, and `buildCreateCommand` emits `--no-git`/`--install` only for non-defaults. The steps themselves are `apps/cli/src/writer/post-steps.ts` (a failed install exits 1, a failed git step only warns): 60 s per git command, 10 min for the install, then `stopTree` (`src/spawn.ts`: taskkill on Windows; elsewhere SIGTERM then SIGKILL, descendants from /proc on Linux, `ps` on macOS; on Windows, programs a hook runs through another Git Bash script escape taskkill) and the new repository's `*.lock` files are removed. They never reject. Git runs without `GIT_DIR` and the like, `init` + `symbolic-ref` (git < 2.28 has no `--initial-branch`), and commits with `--no-verify`, which doesn't skip `prepare-commit-msg` or `post-commit`.
- Generator: `packages/generator` is pure (no I/O); `packages/templates` holds modules + files. Template files live in `templates/<module>/**` (`dot-<name>` becomes `.<name>`) and are embedded into `src/generated/files.ts`: after editing any template run `pnpm --filter @defied-forge/templates embed` (a drift test fails otherwise). Placeholders are `__name__` (not `{{}}`); slots are whole-line `forge:slot <name>` comments. Dependencies are listed by name; versions only in `src/versions.ts`.
- Prism components in generated apps come from `pnpm --filter @defied-forge/templates sync:prism` (pinned prism-cli, network). The sync CLIs (prism-cli, shadcn, drizzle-kit) install from `packages/templates/sync-tools/*/package-lock.json` (`lock:sync-tools` after a version bump) with no install scripts, a token-free env and a home/npm config/cache of their own (`src/sync-tools.ts`); they run only under GitHub Actions or with `FORGE_SYNC_LOCAL=1` (third-party code from the network). Lockfiles take no version younger than 7 days (`--before`), like pnpm's `minimumReleaseAge: 10080` + `trustPolicy: no-downgrade` in pnpm-workspace.yaml; `.github/workflows/sync-snapshots.yml` runs the shadcn/Prism syncs weekly and opens a PR (not on PR CI). `src/ui.lock.json` holds the hash of what each sync wrote (only the syncs write it): a component edited by hand fails the templates test, offline. Never edit `templates/ui-prism/src/components/ui/*.tsx` except the `index.ts` barrel.
- shadcn/ui (`--ui shadcn`) comes from `pnpm --filter @defied-forge/templates sync:shadcn` (pinned shadcn CLI in a scratch Next project, network) into `templates/ui-shadcn`: never edit it by hand. The CLI's dependencies must be pinned in `versions.ts` (the sync refuses otherwise). Components import `cn` from the `cn` package (shadcn's clsx + tailwind-merge replacement); globals.css imports `shadcn/tailwind.css`, so `shadcn` is a dev dependency of generated projects.
- UI layers (`packages/templates/src/ui.ts`): logic is shared (`base`, `auth-better-auth` with the `useAuthForm`/`useSignOut` hooks, `web-api-client`); only markup is per library (`ui-prism`, `ui-shadcn` + `ui-shadcn-app`, `auth-ui-*`, `web-api-ui-*`). `test/ui-parity.test.ts` requires the same hand-written files, exports and slots in every library. Lint/format excludes come from `UI_GENERATED_PATHS` (the lint modules fill `biome-ui-ignores` / `prettier-ui-ignores`).
- A config value with no module is reported as `pending` ("Not generated yet"), never dropped. The project name lives only in `package.json`/README (TS reads it from package.json) so long names can't break formatter checks.
- M2 modules: `pm/pnpm`, `db/postgres-drizzle`, `auth/better-auth`, `addon/docker`, `addon/github-actions`, `addon/vitest` (order in `packages/templates/src/index.ts` = slot fill order). Docker/GitHub Actions are pnpm-only until M3; Better Auth needs Postgres. Cross-module fills use `slots(config)` and the other module's `when` (see db-postgres-drizzle.ts).
- Env vars come from modules (`env`); the CLI writes the local `.env` (random secrets, `local: "secret"`; machine-only values, `local: { value }`; `local: { idPrefix }` = prefix + 8 random hex; `localOnly` keeps a value out of `.env.example`), never the pure generator. In production the server refuses to start (`src/instrumentation.ts` -> `src/lib/auth-env.ts`, also checked in `getAuth()`) without an https `BETTER_AUTH_URL` (http only for localhost), a `BETTER_AUTH_SECRET` of 32+ chars, no whitespace, with 16+ distinct ones that isn't Better Auth's public default (`BETTER_AUTH_SECRETS` and `BETTER_AUTH_TRUSTED_ORIGINS` refused) and a valid `AUTH_IP_HEADER` or `TRUSTED_PROXIES` (a spoofable `x-forwarded-for` is never the fallback; proxies go through Better Auth's own parser, `@better-auth/core` pinned to the better-auth version, min /8 IPv4, /29 IPv6 (Cloudflare's 2a06:98c0::/29); `forwarded` refused); the local `.env` says `x-forwarded-for`. `rateLimit.enabled` and `disableOriginCheck: false` follow the build-time `NODE_ENV` (Better Auth skips origin checks when `TEST` is set at runtime); `ipv6Subnet: 48`. `next dev` refuses a non-localhost base URL in any variable Better Auth reads (`configuredBaseURL`), and the generated `dev` script is `next dev -H localhost`. Under `next dev` the auth route refuses requests from HTTP proxies and tunnels (`devRequestProblem`: Host/x-forwarded-host local, at least one x-forwarded-for hop, all loopback, no proxy headers; Next sets x-forwarded-* itself, so values are checked, not presence; a client can send its own, so headers never stand in for the socket), `BETTER_AUTH_TRUSTED_ORIGINS` is refused, and instrumentation (`src/lib/dev-loopback.ts`, probing through the `net.server.socket` diagnostics channel) exits unless Next listens on loopback only (no `-H 0.0.0.0`, no plain `next dev`), then holds the loopback address Next isn't on (127.0.0.1 or ::1) and forwards it, or exits when another process holds it. Raw TCP tunnels (ssh -R) can't be detected. The Hono/NestJS API listens on 127.0.0.1 unless `NODE_ENV=production` (the Dockerfile/compose set it; not `localhost`, which is ::1 for the server but 127.0.0.1 for the web app's fetch in a container without IPv6), on `API_PORT` (default 4000; `PORT` is the web app's, since both load the root `.env`, and the API's fallback only in production, for hosts that inject it; compose pins `API_PORT` to 4000). Generated `engines.node` is `^22.13.0 || >=24` (`NODE_ENGINES`, what `@eslint/config-helpers` needs). The rate limiter runs before routing, so `customRules["/**"]` (`src/lib/auth-rate-limit.ts`) skips paths that aren't Better Auth endpoints (no `rate_limit` row per made-up path); a before hook caps name (100) and image (2048) on sign-up/update-user (422); `encryptOAuthTokens: true`. `next.config.ts` sends security headers (CSP only `frame-ancestors` for now) and no X-Powered-By; NestJS disables it too. With Vitest, auth projects ship `src/lib/auth-env.test.ts` (and the email tests), and a separate API's web client ships `src/lib/api.test.ts`; packages/templates runs them against the templates. No example test ships (`passWithNoTests`). Next steps and READMEs start the database with `docker compose up -d --wait db` (healthcheck, so `db:migrate` doesn't race Postgres's first start). Lint skips what `.gitignore` lists (Biome `vcs.useIgnoreFile`; ESLint `includeIgnoreFile` from `@eslint/config-helpers` with `gitignoreResolution`, since ESLint 9 doesn't re-export it) and Biome reads Tailwind v4 at-rules (`css.parser.tailwindDirectives`); generated `biome.json` is strict JSON (no comments). Compose publishes on 127.0.0.1 only, with a random superuser password from `.env` (`POSTGRES_PASSWORD`, `local: "secret"`, `localOnly`; blanked in the app/api services' `environment`) and a `COMPOSE_PROJECT_NAME` per copy (`local: { idPrefix }`, so copies don't share containers or volumes); Postgres apps connect as the non-superuser `app` role (init script in compose `configs`, `POSTGRES_APP_ROLE_SQL`). No `db:studio` (drizzle-kit studio takes SQL from any website). The CLI writes `.env` with mode 0600. A development build (`next build --debug-prerender`: NODE_ENV "development" inlined, Next's private `__NEXT_DEV_SERVER` define empty outside `next dev`) refuses to start unless `ALLOW_DEVELOPMENT_BUILD=1` with `BETTER_AUTH_URL` on http://localhost (command line only, never in the module's env list, so the CLI never writes it to `.env`; `isDevelopmentBuild()` in auth-env.ts; the last describe of build.e2e catches it if a Next upgrade drops the define). Better Auth is created lazily (`getAuth()`) so builds without secrets stay clean; `AuthStatus` awaits `headers()` before `getAuth()` on purpose.
- OAuth (GitHub, Google) is not a menu option, so it never multiplies the build matrix: `src/lib/oauth.ts` enables each provider only when its `*_CLIENT_ID` and `*_CLIENT_SECRET` are set (read per request; the sign-in/up pages call `connection()`). `accountLinking.requireLocalEmailVerified: true` is pinned: email sign-ups are unverified, so auto-linking would allow account takeover. The build test proves the wiring with fake GitHub credentials (`POST /api/auth/sign-in/social` returns `{ url }`, it is not a redirect), and drives the whole GitHub flow against a local stub (a `NODE_OPTIONS=--import` preload sends the server's fetches to github.com/api.github.com there; Better Auth hardcodes those hosts) to prove an unverified local account isn't linked and a verified one is. Generated code calls `getAuth().api` only for `getSession` (`test/auth-api-calls.test.ts`): direct API calls skip the rate limiter, which runs only in Better Auth's HTTP router. In development `baseURL` is `devBaseURL()` (`src/lib/auth-env.ts`): Next's `PORT` while `BETTER_AUTH_URL` is unset or still the CLI's `http://localhost:3000` (changed values stay as written), so callbacks follow `dev --port`; instrumentation prints the callback URLs to allow. Production: `BETTER_AUTH_URL` only.
- Migrations: the initial migration (Better Auth tables, incl. `rate_limit` for `rateLimit.storage: "database"`) is generated by the pinned drizzle-kit with `pnpm --filter @defied-forge/templates sync:migrations` (network) into `templates/migrations-<pg|sqlite>/drizzle`; without auth projects get `migrations-<dialect>-empty` (journal only). `src/migrations.lock.json` hashes the schema + drizzle versions (`input`) and the shipped migration files (`sql`): the templates test fails when an auth schema changes without re-syncing. Compose and the next steps use `db:migrate`; never `db:push` (it conflicts with migrations on the same database).
- Workspaces: modules declare `files`/`packageJson`/`env` per workspace (`root` = repo-level files, `web` = the Next app, `api` = apps/api, `db` = packages/db), as values or functions of the config. `--layout single` puts them all at the root with one package.json; `turborepo` uses root, apps/web/, apps/api/, packages/db/ (`@repo/db`, built with tsup; `workspace:*`, or `*` for npm). One `.env` at the root (`envDir`): next.config, the API (`src/env.ts`, imported first) and drizzle.config load it. Web ↔ API: `API_URL` + `src/lib/api.ts`; the API's `/health` pings the database. Database/auth files go through `db-package.ts`, compose DB wiring through `db-compose.ts`.
- Package-manager differences live only in `packages/templates/src/package-managers.ts` (install, run, Docker/CI setup, compose commands). npm installs in CI/Docker run through `npx npm@NPM_VERSION`: Node 22's npm 10 rejects npm 11 lockfiles.
- Build matrix: `apps/cli/scripts/matrix.ts` (bundled to `dist-matrix/`, never published) lists and runs stacks; `.github/workflows/matrix.yml` runs 100 nightly / 7200 weekly; each stack runs only `build.e2e` (`pack.e2e` rebuilds `dist/`, so it never runs next to a stack). `FORGE_BUILD_ARGS="--pm bun ..."` runs the build test for any stack locally.
- Workflow rules (`apps/cli/test/workflow-rules.ts`, on parsed YAML, checked for every file in `.github/workflows`): actions pinned to a commit with `# vX.Y.Z`, no dependency cache, `persist-credentials: false` unless the job itself has `contents: write`. An action without a rule there fails: add one after checking what it caches and which credentials it keeps. `main` takes PRs only, and its ruleset requires the three CI jobs by name (renaming one blocks every merge until the ruleset follows).
- Releasing: Changesets + `.github/workflows/release.yml` (trusted publishing with provenance); `scripts/publish-cli.mjs` stages a clean package with no dependencies (tsup bundles every runtime package, `apps/cli/scripts/bundled.ts`; `--from-stage` refuses a staged manifest that differs from the checkout). release.yml's `build-cli` job builds it from a fresh checkout (`pnpm install --ignore-scripts --filter @defied/forge-cli...`), checks the staged bytes (`FORGE_PACKAGE_DIR=.release/package` for `bundle.test`/`pack.e2e`), uploads them and hands the artifact id + `publish-cli.mjs --digest` as job outputs; `publish` (the only job with `id-token`) downloads by id and refuses a stage whose digest differs (`FORGE_STAGE_SHA256`); `version` (contents read, no token) runs `changeset version` and uploads the diff as a patch; `version-pr` (no node/pnpm) applies only `.changeset/*.md` deletions, `apps/cli/CHANGELOG.md` and the `version` line of `apps/cli/package.json`, then opens the PR; `tag` tags and releases only when `npm view <version> gitHead` is this commit. CI and release jobs restore no dependency cache. THIRD_PARTY_LICENSES.md also lists the embedded template sources (`packages/templates/licenses/*.json`, written by the syncs); licences outside MIT/ISC/BSD/Apache-2.0 fail. Bundled packages are pinned exactly (`test/package.test.ts`). `test/pack.e2e.test.ts` installs the exact tarball with npm and runs it. forge.json v1 is defined in `packages/stack-config/src/forge-json.ts` (also served as JSON Schema at `/schema/forge-v1.json`).
- The build test needs Docker (`FORGE_SKIP_DOCKER=1` skips only Docker parts, refused under `CI=true`). Auth checks are registered with `authIt`: in CI an auth stack fails unless every one ran. It strips Vitest's injected env (BASE_URL, NODE_ENV...) from child processes: Better Auth's client reads BASE_URL.
- `pnpm --filter @defied/forge-cli test:build` installs, lints, type-checks, builds and serves a generated project (slow, online; CI job `generate-build`; `generate-build-api` runs `build.e2e` on a turborepo + NestJS + npm stack, one of the nightly ones). The writer stages into `.<name>.forge-<hex>` and renames into place.
- `pnpm test` never replays the CLI's tests from turbo's cache (they read the git index, `scripts/` and the root's files), and reruns the templates' when `.github/` changes (`turbo.json`).
- `apps/cli/test/paused-create.ts` stops the built CLI after three written files, for tests that interrupt it mid-write (signals: Linux/macOS only; `child.kill` on Windows skips the handlers).
- `apps/cli` e2e tests run `dist/`; a running `pnpm dev` (`tsup --watch`) rebuilds it mid-run on source edits and causes spurious `MODULE_NOT_FOUND`. Stop dev or re-run.

### Web notes

- UI components come from Defied Prism (`prism add <name>` in apps/web, Tailwind style). Never edit them for Next concerns: `prism sync` overwrites them. Import only from `@/components/ui` (a `"use client"` barrel).
- Brand colors live in `packages/brand`. After changing them run `pnpm --filter web theme`; `apps/web/test/theme.test.ts` fails if `src/styles/prism-theme.css` drifts.
- Accent text uses the `link` token (`text-prism-link`), not `primary`: it is AA on both themes.
- `check-types` runs `next typegen` first (typedRoutes). typedRoutes omits bare "/docs" for the optional catch-all: link it via `DOCS_HOME` in site-chrome.tsx.
- Docs: Fumadocs (fumadocs-ui is aliased to @fumadocs/base-ui). Pages live in `apps/web/content/docs`; option tables come from `<StackOptionsTable />` / `<CompatibilityRules />` (schema-generated, so not indexed by search). `--color-fd-*` are mapped to Prism tokens in index.css.
- Fonts: next/font variables are set on `<html>` (index.css derives `--prism-font-*` on :root). Mono ligatures are disabled so `--flag` never renders as an em dash.
- Hero uses React Bits LaserFlow, vendored unmodified in `src/components/reactbits/`; re-fetch from reactbits.dev instead of editing.

## Common Commands

- `pnpm install` - Install dependencies
- `pnpm dev` - Start development server
- `pnpm build` - Build for production
- `pnpm test` - Run tests (all workspaces via turbo)
- `pnpm lint` / `pnpm format` - Biome check / fix (`biome.jsonc`; CI runs `biome ci .`). Template sources, generated files, vendored Prism/React Bits and Markdown are excluded: Biome rewrites changeset front matter into a heading. `biome migrate` turns `recommended: true` into `preset: "none"` (all rules off): keep `preset: "recommended"`.
- `pnpm dev:cli` - Build and run `forge create`

## Better Fullstack project context

`bts.jsonc` is the authority for the current Stack Graph. Its `stackParts` array owns role selection and `ownerPartId` bindings. Top-level option fields are a compatibility projection and must not become a second mutation path.

### Stack Parts, ownership, and evidence

- `appPlatform:typescript:opentui`. Evidence is `listed` with `unverified` freshness. Verification maintainer: @Marve10s.
- `containerOrchestration:universal:docker-compose`. Evidence is `listed` with `unverified` freshness. Verification maintainer: @Marve10s.
- `continuousIntegration:universal:github-actions`. Evidence is `listed` with `unverified` freshness. Verification maintainer: @Marve10s.
- `developerEnvironment:universal:devcontainer`. Evidence is `listed` with `unverified` freshness. Verification maintainer: @Marve10s.
- `frontend.css:typescript:tailwind`. It belongs to `frontend:typescript:next`. Evidence is `listed` with `unverified` freshness. Verification maintainer: @Marve10s.
- `frontend.forms:typescript:react-hook-form`. It belongs to `frontend:typescript:next`. Evidence is `listed` with `unverified` freshness. Verification maintainer: @Marve10s.
- `frontend:typescript:next`. Its generated target is `apps/web`. Evidence is `listed` with `unverified` freshness. Verification maintainer: @Marve10s.
- `workspaceRunner:universal:turborepo`. Evidence is `listed` with `unverified` freshness. Verification maintainer: @Marve10s.

### Installed-version authority

Use `bts.jsonc` for the generator and schema version. Use local package manifests and lockfiles for installed dependency versions. Do not assume that documentation for a newer Better Fullstack release matches this project.

### Compatibility and lifecycle safety

Run `create-better-fullstack context --json` for bounded roles, capabilities, evidence, compatibility issues, and safe next actions. Run `create-better-fullstack doctor --json` before repairing graph drift. Existing-project writes must start with a plan and use the exact review token. Use `create-better-fullstack recipes check --json` before editing recipe-owned paths or managed regions, and use recipe history plus project recovery commands to undo a reviewed operation.

User code outside an explicit Better Fullstack managed region is not generator-owned. Missing or changed managed-region hashes stop recipe planning for manual review.

<!-- <better-fullstack:recipes sha256=e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855> -->

<!-- </better-fullstack:recipes> -->

## Maintenance

Keep AGENTS.md updated when:

- Adding/removing dependencies
- Changing project structure
- Adding new features or services
- Modifying build/dev workflows

AI assistants should suggest updates to this file when they notice relevant changes.
