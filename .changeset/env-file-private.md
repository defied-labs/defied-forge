---
"@defied/forge-cli": patch
---

The local .env the CLI writes (it holds the auth secret) is readable by its owner only (0600) on macOS and Linux.
