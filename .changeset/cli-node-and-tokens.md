---
"@defied/forge-cli": patch
---

The CLI now declares Node.js `>=22.12.0` (what its `commander` dependency requires; npm now warns on earlier Node 22 releases, which commander doesn't support), and loads `@defied/prism-tokens` 0.4.1, the version its terminal theme is built and tested with (it shipped 0.2.0).
