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
│   ├── cli/         # @defied/forge-cli (npm bin `forge`): Ink wizard, zod config schema, tsup bundle (Node >=22)
│   ├── tui/         # OpenTUI experiment (Bun only; OpenTUI needs Node >=26.4 + experimental FFI)
├── packages/
│   ├── brand/       # Brand overrides (mint #5ad1a1) on Prism tokens: feeds web theme CSS + CLI palette
│   ├── cli-ui/      # CLI design system: Ink 8 + @inkjs/ui themed from @defied-forge/brand
│   ├── stack-config/# Single source of truth for options, rules, flags, command builder (CLI + web)
│   ├── config/      # Shared tsconfig
│   ├── env/         # Typed env
```

### CLI notes

- `packages/stack-config` is the single source of truth for flags, wizard steps, defaults and compatibility rules. The CLI, the web builder and /docs all read it; `apps/cli/test/cli.e2e.test.ts` runs every builder-generated command through the real binary.
- `pnpm-workspace.yaml` `packageExtensions` gives `@inkjs/ui` and `ink-testing-library` the React/Ink peers they forget to declare; without it they load apps/web's React and Ink fails with "Invalid hook call".
- Test Ink render errors with `renderToString` (rethrows); live `render` routes them to Ink's ErrorBoundary.
- Run options (`git`, `install`, in `stack-config/src/run.ts`) are not `ProjectConfig` and never reach `forge.json`. The wizard asks them only when it runs; fully-flagged commands (the builder's) use `RUN_DEFAULTS`, and `buildCreateCommand` emits `--no-git`/`--install` only for non-defaults.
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
