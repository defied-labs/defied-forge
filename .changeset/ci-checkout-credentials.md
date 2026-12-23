---
"@defied/forge-cli": patch
---

The generated GitHub Actions workflow leaves less behind for its own install and build steps: checkout runs with `persist-credentials: false` (the job's token is no longer written to `.git/config`), and with bun, `setup-bun` runs with `no-cache: true` (a dependency's install script could otherwise overwrite the cached bun binary once and run on every later CI run).
