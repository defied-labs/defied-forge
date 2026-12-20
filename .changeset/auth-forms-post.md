---
"@defied/forge-cli": patch
---

Better Auth: the sign-in and sign-up forms use `method="post"`. Submitted before the page's JavaScript loaded, they used to send the email and password in the URL (`GET /sign-in?email=…&password=…`), where browser history and proxy logs keep them.
