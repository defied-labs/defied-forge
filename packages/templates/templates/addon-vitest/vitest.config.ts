import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  // Same "@/..." imports as the app (tsconfig paths).
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  // Until the project has tests of its own, `test` (and CI) passes instead of failing with "No test files found".
  test: { include: ["src/**/*.test.{ts,tsx}"], passWithNoTests: true },
});
