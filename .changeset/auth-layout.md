---
"@defied/forge-cli": patch
---

Auth layout: the sign-in/up form footer is stacked (button, then the link to the other form), so the spinner no longer reflows it and moves the card. The signed-in row wraps and breaks long emails instead of overflowing on narrow screens. shadcn/ui: toasts use sonner's `richColors` (an error toast looks like one), busy buttons no longer change colour on hover, and Sign out is `type="button"`.
