import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/**/*.test.{ts,tsx}"],
    // Real install + build: slow and online. Runs via `pnpm test:build` (vitest.build.config.ts).
    exclude: ["test/build.e2e.test.ts", "test/pack.e2e.test.ts", "**/node_modules/**"],
    testTimeout: 20_000,
  },
});
