---
"@defied/forge-cli": patch
---

Projects with Postgres and Docker give the database role the app uses a random password of its own (it was `app`). `.env.example` now lists both database passwords, empty, so whoever clones the project knows what to fill in before `docker compose up`.
