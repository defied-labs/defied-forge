---
"@defied/forge-cli": patch
---

Better Auth: code that imports `src/lib/auth.ts` outside Next (a `tsx` script, your own tests) with `NODE_ENV=development` is no longer mistaken for a development build: the check now also requires `NEXT_RUNTIME`, which Next defines in every server bundle. `next build --debug-prerender` served by `next start` is still refused.
