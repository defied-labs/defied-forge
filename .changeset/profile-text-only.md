---
"@defied/forge-cli": patch
---

Better Auth projects: a profile update whose name or image isn't text is refused with a 422. It used to reach the database and answer with a server error.
