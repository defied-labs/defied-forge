---
"@defied/forge-cli": patch
---

A project name that cannot be used (its folder already exists and is not empty, or the name is not valid on every
OS) is reported as soon as it is known: at the name step, or before the first question when it is passed on the
command line. It used to surface only after the whole wizard.
