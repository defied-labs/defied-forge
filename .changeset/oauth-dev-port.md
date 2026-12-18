---
"@defied/forge-cli": patch
---

Better Auth: in development, GitHub/Google sign-in comes back to the port the dev server runs on (`dev --port 3101`, or 3000 taken), not to `BETTER_AUTH_URL`'s port. Only while `BETTER_AUTH_URL` is unset or still the `http://localhost:3000` the CLI wrote: a value you changed (port forwarding, `https://localhost`, a tunnel) is used as written. When the port differs, the dev server prints the callback URLs to allow in each provider's settings. Production builds still use `BETTER_AUTH_URL` only.
