---
"@defied/forge-cli": patch
---

Better Auth: `next start` refuses to serve a development build (`next build --debug-prerender`, or `experimental.allowDevelopmentBuild`), whose code has rate limiting, origin checks and the production auth checks off. To debug one on your machine, start it with `ALLOW_DEVELOPMENT_BUILD=1` on the command line and `BETTER_AUTH_URL` on `http://localhost`: it counts only there, so a value left in a `.env` can't open a development build on a server. `next dev` and normal builds are unchanged.
