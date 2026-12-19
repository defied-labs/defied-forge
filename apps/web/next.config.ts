import "@defied-forge/env/web";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { createMDX } from "fumadocs-mdx/next";
import type { NextConfig } from "next";

const appDir = dirname(fileURLToPath(import.meta.url));
const workspaceRoot = resolve(appDir, "../..");
const turbopackRoot = existsSync(join(workspaceRoot, "packages")) ? workspaceRoot : appDir;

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
