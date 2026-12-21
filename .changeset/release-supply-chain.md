---
"@defied/forge-cli": patch
---

THIRD_PARTY_LICENSES.md now also credits the shadcn/ui and Defied Prism sources embedded in the CLI's templates, and the release refuses any bundled package whose licence isn't MIT, ISC, BSD or Apache-2.0 (it used to print "UNKNOWN"). Bundled packages are pinned to exact versions, and the published package is the one the build job hashed.
