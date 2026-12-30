---
"@defied/forge-cli": patch
---

Better Auth projects: the dev server refuses auth requests from other websites also when `TEST` is set in its environment, as it is when Vitest starts it. Better Auth turns that check off there by default. Production builds already refused them.
