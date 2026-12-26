---
"@defied/forge-cli": patch
---

`--addons` also takes a list separated by spaces. In PowerShell, pnpm installed through npm turns
`--addons docker,vitest` into `docker vitest`, so the command the website's builder gives you failed there.
