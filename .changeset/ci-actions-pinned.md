---
"@defied/forge-cli": patch
---

GitHub Actions: the generated `ci.yml` pins every action to a commit SHA (with its version in a comment) and moves to the current majors: checkout v7, setup-node v7, pnpm/action-setup v6, setup-bun v2.2. setup-node's automatic cache is off, so the first CI run of a project created without `--install` (no lockfile yet) no longer fails.
