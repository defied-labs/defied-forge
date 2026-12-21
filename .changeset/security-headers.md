---
"@defied/forge-cli": patch
---

Generated apps send X-Content-Type-Options, X-Frame-Options, a frame-ancestors CSP, Referrer-Policy and (in production) HSTS, and no X-Powered-By (Next.js and the NestJS API). The README says the proxy must be the only way to reach the app, and how to bind it to 127.0.0.1.
