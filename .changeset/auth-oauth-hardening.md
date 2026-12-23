---
"@defied/forge-cli": patch
---

Better Auth projects: Google sign-in uses the redirect flow only (posting a Google ID token to /sign-in/social is refused: it skips the state and PKCE checks), and the provider's ID token is never stored (Better Auth doesn't encrypt it). Names and image URLs from GitHub or Google are capped like sign-up's (name cut to 100 characters, an image URL over 2048 dropped). The rate limiter writes no counter row for made-up OAuth callbacks, callbacks of providers that are off or reset-link tokens; any other endpoint with a path parameter (from a plugin) and any request outside /api/auth keep their limit instead of going unlimited.
