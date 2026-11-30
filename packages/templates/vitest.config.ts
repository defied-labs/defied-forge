import { defineConfig } from "vitest/config";

export default defineConfig({
  // templates/** holds the generated projects' own files (including their example tests): never run them here.
  test: { include: ["test/**/*.test.ts"] },
});
