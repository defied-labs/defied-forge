---
"@defied/forge-cli": minor
---

Better Auth projects can sign in with GitHub and Google. Both providers are wired in and stay off until their client
ID and secret are set in `.env` (`GITHUB_CLIENT_ID`/`GITHUB_CLIENT_SECRET`, `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET`);
the sign-in and sign-up pages then show a "Continue with" button for each configured provider. Without them the app
works exactly as before, with email and password. The README explains how to create the OAuth apps.
