# @defied/forge-cli

Generate a production-ready Next.js application from a short menu of options that work together. CI generates every
combination on each change. Every night a build matrix also installs, lints, type-checks, tests, builds and serves a
set of them that covers every three options that can go together, and starts those with the Docker addon with
`docker compose up`.

```bash
npx @defied/forge-cli create my-app
# or: pnpm dlx @defied/forge-cli create my-app   /   bunx @defied/forge-cli create my-app
```

The wizard asks only for what you don't pass as flags and never offers an incompatible combination.
Requires Node.js 22.12 or later.

## What you get

- Next.js App Router, TypeScript, Tailwind CSS v4, and UI components as source in `src/components/ui`:
  [Defied Prism](https://www.npmjs.com/package/@defied/prism-cli) (default) or [shadcn/ui](https://ui.shadcn.com)
- A database: Postgres or SQLite through Drizzle ORM
- Authentication: Better Auth with email and password (sign-up and sign-in pages included), plus GitHub and Google
  sign-in once their OAuth credentials are set
- An API: Next.js route handlers, Hono, or NestJS (in a Turborepo)
- Addons: Docker (`docker compose up --build` runs everything), GitHub Actions CI, Vitest
- Lint and format: Biome, or ESLint + Prettier
- A local `.env` with a fresh random secret (never committed), and the next steps printed in order

## Options

| Flag | Values |
| --- | --- |
| `--layout` | `single`, `turborepo` |
| `--backend` | `next`, `hono`, `nestjs` (Turborepo only) |
| `--ui` | `prism` (default), `shadcn` |
| `--db` | `postgres-drizzle`, `sqlite-drizzle`, `none` |
| `--auth` | `better-auth` (needs a database), `none` |
| `--addons` | comma-separated: `docker`, `github-actions`, `vitest`, `agent-rules`, or `none` |
| `--lint` | `biome`, `eslint`, `none` |
| `--pm` | `pnpm`, `npm`, `bun` |
| `--git` / `--no-git` | initialize a repository with one commit (default: on) |
| `--install` / `--no-install` | install dependencies after generating (default: off) |
| `-y, --yes` | accept defaults for everything not passed |
| `--dry-run` | print the resolved stack as JSON and write nothing |

```bash
npx @defied/forge-cli create shop --yes --db sqlite-drizzle --pm bun
```

## forge.json

Every project records its stack in `forge.json` (format version 1). `forge generate` rebuilds the project from
it into an empty folder. Another release of Forge may write some files differently, and says so:

```bash
npx @defied/forge-cli generate copy --config shop/forge.json
```

## How it ships

The CLI is one JavaScript file with its dependencies bundled in, exactly the versions it was tested with, so every
package manager runs the same code. We didn't want to make another black box, so we didn't minify it: you can read
what runs on your machine. Third-party notices are in `THIRD_PARTY_LICENSES.md`.

## License

MIT for the CLI. The code it generates is yours, with no restrictions (MIT-0).
Source and issues: https://github.com/defied-labs/defied-forge
