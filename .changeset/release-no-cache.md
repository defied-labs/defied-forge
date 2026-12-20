---
"@defied/forge-cli": patch
---

Release: the job that builds the published package no longer restores the shared pnpm cache, so a cache written by another workflow can't reach the tarball that is published with provenance.
