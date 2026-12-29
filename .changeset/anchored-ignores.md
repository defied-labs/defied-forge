---
"@defied/forge-cli": patch
---

Generated ignore files no longer hide your own files. `.gitignore` skips `dist`, `out` and `coverage` only where a build or a test run writes them, so a page at `src/app/out` is committed; `.dockerignore` does the same for `dist`. Biome and Prettier skip the UI library's files only in the web app, so `apps/api/src/lib/utils.ts` is checked.
