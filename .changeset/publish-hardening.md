---
"@defied/forge-cli": patch
---

The CLI now ships with its runtime dependencies (Ink, React, @inkjs/ui, commander, zod, Prism tokens) bundled into `dist/`: `npx @defied/forge-cli` installs nothing else and runs exactly the versions it was tested with, whatever the package manager (npm, pnpm, yarn, bun). Publishing runs no lifecycle scripts (`npm publish --ignore-scripts`) and refuses a staged package whose manifest, file list, README or LICENSE differs from what the release checkout stages, or that declares any dependencies. The package includes `THIRD_PARTY_LICENSES.md` with the licence of every bundled package.
