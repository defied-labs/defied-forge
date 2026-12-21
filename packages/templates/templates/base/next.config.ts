// forge:slot next-config-imports
import type { NextConfig } from "next";
// forge:slot next-config-preamble

// On every response. HSTS only in production builds (`next build` and `next start` run with NODE_ENV=production):
// browsers ignore it over http, and it would pin https on a development host they reach over https.
const SECURITY_HEADERS = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  // No other site may frame the app (clickjacking): the old header and its CSP form.
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  ...(process.env.NODE_ENV === "production"
    ? [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" }]
    : []),
];

const nextConfig: NextConfig = {
  // Type-safe <Link href>: a typo in a route fails `check-types` instead of shipping a 404.
  typedRoutes: true,
  // `next dev` would write an AGENTS.md into the project whenever it detects an AI coding agent.
  agentRules: false,
  // No `X-Powered-By: Next.js`.
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: SECURITY_HEADERS }];
  },
  // forge:slot next-config
};

export default nextConfig;
