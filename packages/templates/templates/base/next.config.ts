// forge:slot next-config-imports
import type { NextConfig } from "next";
// forge:slot next-config-preamble

const nextConfig: NextConfig = {
  // Type-safe <Link href>: a typo in a route fails `check-types` instead of shipping a 404.
  typedRoutes: true,
  // `next dev` would write an AGENTS.md into the project whenever it detects an AI coding agent.
  agentRules: false,
  // forge:slot next-config
};

export default nextConfig;
