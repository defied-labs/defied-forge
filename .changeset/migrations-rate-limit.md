---
"@defied/forge-cli": minor
---

Generated projects create their tables with migrations from the first run. The initial migration ships in `drizzle/`
(Better Auth's tables; an empty journal without auth), the first next step is `db:migrate` instead of `db:push`, and
compose's `migrate` service applies migrations before the app starts instead of `db:push --force`. `db:push` stays for
prototyping on a throwaway database. Better Auth now keeps its rate-limit counters in the database (`rate_limit` table),
so limits survive restarts and hold across instances.
