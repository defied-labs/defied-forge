---
"@defied/forge-cli": patch
---

Auth form: the button you pressed shows a spinner and stays focusable (`aria-busy`) instead of being disabled, so keyboard focus no longer drops to the page; the other buttons are disabled meanwhile. One request at a time: a second submit, or Enter during a GitHub/Google redirect, is ignored, and after a successful sign-in the form stays busy until the page changes. Prism and shadcn/ui.
