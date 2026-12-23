---
"@defied/forge-cli": patch
---

Better Auth projects can no longer be made to store or log attacker-sized data:

- Auth requests with a body over 16 KB are refused (413) before Better Auth reads them, also when the body arrives in chunks: Better Auth logs a refused callback URL in full.
- Starting an OAuth flow (/sign-in/social, /link-social) refuses `additionalData` and bodies over 4 KB (422): Better Auth stores that request for 10 minutes, and /sign-in/social needs no account.
- Sign-up refuses an email over 254 characters (422), like names over 100 and image URLs over 2048.
- A session keeps at most 512 characters of the User-Agent header.
- compose.yaml rotates the app's and the API's logs (10 MB × 3).
