import { defineConfig } from "vitest/config";

/** Generate & build: installs and builds a generated project for real. `pnpm --filter @defied/forge-cli test:build`. */
export default defineConfig({
  test: {
    include: ["test/build.e2e.test.ts", "test/pack.e2e.test.ts"],
    testTimeout: 600_000,
    hookTimeout: 720_000,
  },
});
