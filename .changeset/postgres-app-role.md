---
"@defied/forge-cli": patch
---

Postgres projects connect as an `app` role that owns the database but is not a superuser (created by Docker Compose's init script). `db:studio` is gone: drizzle-kit studio accepts SQL from any website you visit while it runs.
