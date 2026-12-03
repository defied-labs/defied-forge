// forge:slot next-config-imports
import type { NextConfig } from "next";
// forge:slot next-config-preamble

const nextConfig: NextConfig = {
  // Type-safe <Link href>: a typo in a route fails `check-types` instead of shipping a 404.
  typedRoutes: true,
  // forge:slot next-config
};

export default nextConfig;
