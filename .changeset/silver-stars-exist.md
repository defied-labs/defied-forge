---
"@defied/forge-cli": minor
---

New `--ui` option (wizard step "UI library"): `prism` (Defied Prism, the default) or `shadcn` (shadcn/ui on Radix,
from the pinned shadcn CLI). Both draw the same pages: home, sign-in and sign-up, the session and the API status.
shadcn projects follow the system's light or dark theme. Each linter skips the files your UI library's CLI writes, so
`shadcn add` or `prism sync` never fail `lint`. `forge.json` gains an optional `ui` field; files without it mean
`prism`, so existing projects are unchanged.

Sign-in and sign-up no longer stay disabled after a network error: the form shows the error and can be submitted again.
