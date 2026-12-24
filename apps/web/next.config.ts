import "@defied-forge/env/web";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { createMDX } from "fumadocs-mdx/next";
import type { NextConfig } from "next";

const appDir = dirname(fileURLToPath(import.meta.url));
const workspaceRoot = resolve(appDir, "../..");
const turbopackRoot = existsSync(join(workspaceRoot, "packages")) ? workspaceRoot : appDir;

// The same set generated projects send (packages/templates/templates/base/next.config.ts). HSTS only in production
// builds: browsers ignore it over http, and it would pin https on a development host they reach over https.
const SECURITY_HEADERS = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  // No other site may frame this one (clickjacking): the old header and its CSP form.
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  ...(process.env.NODE_ENV === "production"
    ? [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" }]
    : []),
];

const nextConfig: NextConfig = {
  // Workspace packages ship TypeScript source.
  transpilePackages: [
    "@defied-forge/brand",
    "@defied-forge/generator",
    "@defied-forge/stack-config",
    "@defied-forge/templates",
  ],
  typedRoutes: true,
  // `next dev` would write an AGENTS.md here whenever it detects an AI coding agent.
  agentRules: false,
  // No `X-Powered-By: Next.js`.
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: SECURITY_HEADERS }];
  },
  reactCompiler: true,
  turbopack: {
    root: turbopackRoot,
  },
  output: "standalone",
  outputFileTracingRoot: workspaceRoot,
};

// Compiles content/docs/*.mdx for Fumadocs (powers `defineDocs` from fumadocs-mdx/macro).
const withMDX = createMDX();

export default withMDX(nextConfig);
