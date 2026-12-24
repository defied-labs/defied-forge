---
"@defied/forge-cli": patch
---

Generated projects with Vitest no longer ship the `site.test.ts` example (it only compared a constant with
package.json). A Turborepo with a separate API server ships `src/lib/api.test.ts` for the web app's API client, run
against a real local server. A stack with nothing worth testing ships no test, and `test` passes until you add one
(`passWithNoTests`). With auth, the README says that the rate limit covers `/api/auth/*` only, so a Server Action
calling `getAuth().api` to sign in, sign up or send an email isn't limited.
