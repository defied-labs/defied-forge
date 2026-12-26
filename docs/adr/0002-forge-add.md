# ADR 0002: `forge add <module>`, adding a module to an existing project

Status: proposed (26/12/2026). Nothing is built. Decisions 1, 2 and 3 are open: each has a recommendation and what the alternatives cost.

## Context

- `forge create` writes a new folder and never comes back. Whoever left out Docker or CI copies it by hand from another generated project.
- `forge.json` records the options and, in `generator`, the CLI version (`packages/stack-config/src/forge-json.ts:10-20`). It lists no files. `generator` is optional free text, and every release so far ignores it when reading (`apps/cli/src/forge-json.ts:65`).
- That is enough to rebuild what the user first got, but only with the same CLI version (63 of 63 files of a real project matched). A newer CLI no longer has the old templates: between 0.1.4 (20/12) and today, 0.1.4's default project has 19 files changed, 11 new and 1 gone.
- Slot markers are removed from generated files (`packages/generator/src/text.ts:86-89`), so a project doesn't show where a module's lines go. `add` has to generate the project twice, without and with the module: the difference is the module's change.

## What each module changes

Lowest to highest over all 7,200 valid configs, each generated without and with the change. `forge.json` comes on top.

| Turned on | Added | Changed | Removed | New in `.env` | Changed, besides README, home page and `AGENTS.md` |
| --- | --- | --- | --- | --- | --- |
| github-actions | 1 | 2-3 | 0 | 0 | nothing |
| agent-rules | 2 | 2 | 0 | 0 | nothing |
| docker | 3 | 3-4 | 0 | 1-2 | `next.config.ts` |
| vitest | 1-5 | 3-6 | 0 | 0 | 1-2 `package.json`, `ci.yml` |
| Lint: none to Biome | 1 | 3-5 | 0 | 0 | `package.json`, `ci.yml` |
| Lint: none to ESLint | 3-4 | 3-7 | 0 | 0 | 1-3 `package.json`, `ci.yml` |
| Database: none to Postgres | 5-8 | 3-9 | 0 | 1-2 | 1-3 `package.json`, `.env.example`, `compose.yaml`, the API's `health.ts` |
| Database: none to SQLite | 5-8 | 4-11 | 0 | 1 | the same, plus `.gitignore` and `Dockerfile` |
| Auth: none to Better Auth | 24-27 | 6-7 | 0 | 10 | `package.json`, `.env.example`, `schema.ts`, the migration journal |
| **Switched** | | | | | |
| Lint: Biome to ESLint | 3-4 | 3-6 | 1 | 0 | 1-3 `package.json` |
| UI: Prism to shadcn/ui | 7 | 6-13 | 9 | 0 | pages, styles, `package.json`, lint config |
| Backend: Next to Hono or NestJS | 1-13 | 1-6 | 1 | 0-2 | `package.json` or `.env.example`, `Dockerfile`, `compose.yaml` |
| Database: Postgres to SQLite | 0 | 8-15 | 0 | 0 | database client, schema, migrations, `compose.yaml` |
| Package manager: pnpm to npm | 0 | 1-8 | 0-1 | 0 | `package.json`, `Dockerfile`, `ci.yml`, `compose.yaml` |
| Layout: single to Turborepo | 19-66 | 3-7 | 17-52 | 0-2 | the app moves to `apps/web` |

- Turning something on never removes a file. Switching removes or rewrites files the user owns.
- Every module also edits the README and the home page (one line in its "included" list), and `AGENTS.md` where there is one. Those are the files people rewrite first.

## Decision 1 (open): what can v1 add?

**Recommended: the four addons**, one or more per run. github-actions and agent-rules only add files. docker needs a few lines in `next.config.ts`, vitest needs `package.json` and a step in `ci.yml`.

| Alternative | What it costs |
| --- | --- |
| Also lint from none | As easy to apply as vitest, but code written without a linter fails it at once, and so does CI if the project has the workflow. |
| Also a database from none | More files people edit (`compose.yaml`, up to 3 `package.json`), and `postgres-drizzle` becomes a public argument before the ORM question in decision 3 is settled. |
| Also auth | 24 to 27 files, and the shipped migration is unusable once the project has its own (below). `add` would end half done, waiting for an install and the user's drizzle-kit. |
| Also switches | Rewriting and removing files the user owns: a migration tool, not `add`. |

Reversible: more modules can come later. A published argument name can't be taken back.

## Decision 2 (open): files the user edited

**Recommended: merge what merges, leave alone what only mentions the module, and stop before writing anything when a file the module needs can't be merged.**

| File | As generated | Edited | Deleted |
| --- | --- | --- | --- |
| README, home page, `AGENTS.md`: only mention the module | updated | merged if clean, otherwise left alone and reported | not brought back |
| `next.config.ts`, `ci.yml`: the module needs them | updated | merged if clean, otherwise stop | stop |
| `package.json` | updated | by key: missing dependencies and scripts are added, the user's versions stay. A script name used for another command: stop | stop |

- **Stop** means nothing is written, exit 1, and the lines to add are printed. Once they are in, `--skip next.config.ts` leaves that file to the user.
- **New files:** a path that already holds something else (the user's own `Dockerfile` or `CLAUDE.md`) stops the run.
- **`.env`** (secrets, not in git): missing names are added at the end. No value is changed or printed, and the file stays 0600. If there is no `.env`, it is created with the new names.
- **Lockfile:** never edited. `add` prints the install command, or runs it with `--install`. Until then CI fails, because it installs from the committed lockfile (`packages/templates/src/package-managers.ts:30`).
- **Why `package.json` goes by key:** merged as text, adding vitest conflicted every time the user had changed scripts and dependencies. By key it never did.
- **Tried** on about 125 configs per addon, with a rewritten README and home page and the user's own dependency, script, CI step and `next.config.ts` option. github-actions, vitest and agent-rules always applied. docker always stopped when the user's option came last in `next.config.ts`, exactly where Forge's slot is (`packages/templates/templates/base/next.config.ts:28`). With the slot after `poweredByHeader` it merged in every config: move it before `add` ships.

| Alternative | What it costs |
| --- | --- |
| Refuse if any file to change was edited | Simplest, never wrong. But every module changes the README and the home page, so it would refuse on nearly every real project. |
| Write conflict markers or `.rej` files | Always finishes, but leaves a `next.config.ts` that doesn't parse and a `forge.json` listing a module that isn't complete. |
| Print a patch, change no existing file | Never wrong, but even the safe edits are left to the user. |

Reversible: yes. Stopping less often later breaks nobody.

## Decision 3 (open): does a new `forge.json` version come first?

**Recommended: no.** `add` works only on projects made by its own version. For any other it writes nothing and prints `npx @defied/forge-cli@<version> add docker`. The comparison is then exact and offline, and `generator` still describes the whole project, so `forge generate` can still rebuild it.

- **Cost:** no project made so far qualifies (0.1.0 to 0.1.7 have no `add`), and each project gets its own version's module, with that version's bugs.
- **Why not today's module on an older project:** a merge without conflicts can still be wrong. Into untouched 0.1.7 projects agent-rules merged 88 times out of 88, yet on the default project it names two files and two settings that aren't there, and all three test files vitest adds fail. Into 0.1.4 projects, docker conflicted 44 times out of 44.

Where the original text could come from instead, for older projects or a later `forge upgrade`:

| Source | `forge.json` | What it gives and costs |
| --- | --- | --- |
| This CLI's output, same version only (recommended) | unchanged, but `generator` is now required and checked | Exact, offline. Own version only. |
| Hashes written at creation | a new field, which every release so far refuses: version 2, or a separate `forge.lock.json` | Tells edited files from untouched ones, but has no text to merge with. Nothing for existing projects. |
| Running the old release's `forge generate` in a temporary folder | unchanged, but `generator` decides what is downloaded and run | Exact for every release. Needs the network and runs old code: up to 0.1.5, on Windows, it could run a `git.exe` from the current folder. |
| Shipping every old generator in the CLI | unchanged | Exact, offline, for every release. 41 to 56 KB gzipped each (the package is 452 KB today). |
| Comparing with the new output only | unchanged | Wrong: 31 files of an untouched 0.1.4 project would look edited. |
| The commit `forge create` makes | unchanged | Exact, offline. Missing in a shallow clone, after a squash, with `--no-git`, or inside another repository. |

**If the ORM becomes its own option** (`postgres-drizzle` split in two), that needs version 2 whatever `add` does:

- `add` first (recommended): v1 writes only `addons`, which the split doesn't touch, and its four argument names stay.
- The split first: `add` waits for a decision it doesn't need. In return, database arguments have their final names from the start.
- `add` with databases, then the split: the worst order. `postgres-drizzle` is public by then and has to stay as an alias.

Reversible: refusing other versions, yes. A new field or version, no: the format is public.

## Migrations: why auth waits

- The shipped `0000_init` works while the project has no migrations of its own.
- After the user's first one it doesn't. drizzle applies only migrations dated later than the last one applied, and the shipped one is dated 21/12/2026: it is skipped without an error and the auth tables are missing. The next `db:generate` then refuses, because two snapshots have the same parent.
- What works: add `auth-schema.ts` and its export, then the user's own `db:generate` and `db:migrate`. That wrote the same statements as the shipped file.
- A database from none doesn't have this problem: there are no migrations yet.

## Safety, whatever is decided above

- **Git is the undo.** With uncommitted changes in the project's folder, or without git, `add` refuses (`--allow-dirty` overrides both). If it fails midway it prints the `git restore` and `git clean` for the files it wrote. It runs git with `-c core.fsmonitor=false`: a plain `git status` ran a program named in the repository's own config.
- **Crash halfway:** there is no new folder to rename into place, as `create` does (`apps/cli/src/writer/write-project.ts:39-51`). Everything is read, merged and checked in memory first. Then come new files, changed files, `.env` and, last, `forge.json`, each through a temporary file and a rename. An error or Ctrl+C puts the originals back. After a kill, running it again with `--allow-dirty` finishes the job (3,510 of 3,510 interruptions in an in-memory prototype).
- **Links:** a linked `.github` folder made the workflow land outside the project. No folder on the way to a file, nor the file itself (`.env` included), may be a link. Paths come only from the generator, which already refuses unsafe ones (`packages/generator/src/paths.ts:10-24`).
- **Not a Forge project:** without a `forge.json` in the current folder, or a `package.json` its options imply, `add` refuses. If a parent folder has the `forge.json`, it says which.
- **Hostile or hand-edited `forge.json`:** today's checks stay (64 KB, strict schema, control characters escaped). `generator` must be exactly `@defied/forge-cli@x.y.z`, and the printed command is built from those numbers, never from the text. If an addon was deleted from the list by hand, files that are already right are left alone and different ones stop the run.
- **Twice:** a module already in `forge.json` is reported, nothing is written, exit 0.

## Tests

- **Every config, fast suite:** on an untouched project `add` gives `create`'s output byte for byte. The prototype did for all 14,400 config and addon pairs, and for all four addons at once on all 450 bare configs. So the weekly matrix already builds every result, and `add` doesn't make it bigger.
- **Nightly:** the 25 pnpm stacks with every addon (`apps/cli/scripts/matrix.ts:78-85`) are created bare, get their addons through `add`, are compared with `create`, then built as today.
- **Every push:** one project created bare, edited as in decision 2, given all four addons, then installed, linted, type-checked, tested and built. Only this test builds merged files.
- **Refusals:** taken path, deleted file, own `test` script, dirty tree, no git, link, other version, hostile `generator`. Each leaves the folder byte for byte as it was.
- **Kills:** after each write, the way `apps/cli/test/paused-create.ts` stops `create`.
- **Same build on both sides:** a build from `main` still carries the last release's number while its templates have moved on, so the version check can't tell the two apart.

## Consequences

- Better: Docker, CI, tests and agent rules can come later, with no new file format and no network.
- Worse: in edited projects the README and `AGENTS.md` may not mention the new module, and projects made before `add` are left out.
- Risk: a bug in one release's `add` stays there for that release's projects. The way out is shipping the old generators in the CLI: the newest `add` would then serve every project since 0.1.0, and `forge.json` still wouldn't change.

## Contract

- `forge add <module...> [--dry-run] [--install] [--skip <file>] [--allow-dirty]`. Exit 0: applied, or nothing to do. 1: refused or stopped with nothing written, or a failed install. 130: cancelled, originals restored.
- Working out the plan is a pure function, like `generate`: current config, wanted config and the project's files in; files to write, files left alone and reasons to stop out. Only the writer touches the disk, and only for a plan with no reason to stop.
