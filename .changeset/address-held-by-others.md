---
"@defied/forge-cli": patch
---

Better Auth projects, three fixes around email addresses:

- A GitHub or Google account whose email isn't verified there no longer gets an account in the app. Anyone could hold your address that way, and their GitHub sign-in still opened the account after you took it back with a password reset. Accounts that already exist keep signing in, so in a deployed app look for two kinds of users: those with `email_verified` false and a GitHub or Google account, and those whose GitHub or Google account is older than their password (`created_at` in `account`). The second kind are mostly people who added a password with a reset, but it is also what an account taken back from someone else looks like. If you added other providers, check that they say when an email is verified: those that never do get no new users.
- A password reset link always opens `/reset-password`. Whoever asked for the link could choose another page or an error page, and three such requests every 10 minutes left the owner of an address without a link that worked.
- The limit of 30 verification emails is for each 10-minute window. It counted every email since the last 10-minute pause, so an app with steady sign-ups stopped sending verification links for a while after 30 of them.
