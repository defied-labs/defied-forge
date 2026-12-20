---
"@defied/forge-cli": patch
---

Docker: the Postgres healthcheck in `compose.yaml` checks over TCP. On the first `docker compose up` the image initialises the database with a server that listens on the socket only and then restarts it; the socket check could pass during that phase and start the migrate step against a server about to stop.
