---
"@defied/forge-cli": patch
---

Better Auth: in development, sign-in works on the port `next dev` is actually serving on (`dev --port 3101`, or the port Next picks when 3000 is taken), not only on the one in `BETTER_AUTH_URL`. Other origins, including other localhost ports, are still refused, and production trusts only `BETTER_AUTH_URL`. OAuth providers still redirect back to `BETTER_AUTH_URL`: set it to the port you use for GitHub/Google sign-in.
