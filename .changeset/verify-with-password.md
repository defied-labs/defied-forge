---
"@defied/forge-cli": patch
---

Better Auth projects, account takeover fixed: someone could register your email address with a password of their own and wait. As soon as you opened the verification email, their password signed in to a verified account in your name.

- The emailed link now opens the sign-in page, and the address is verified only when that account's password is entered there. Better Auth's `/verify-email` endpoint, which needs only the link, is off.
- An account nobody verified is deleted after 24 hours, so its address can sign up again, or sign in with GitHub or Google. Accounts with a session or a GitHub/Google sign-in are never deleted.

Projects you already created don't change by themselves. In one created with 0.2.0, a password reset takes such an account back until you copy the change over. In one created with 0.1.x, where emails aren't verified at all, don't copy the deletion (`unverified-accounts.ts`) unless you first mark your existing users as verified: it would delete them.
