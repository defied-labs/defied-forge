import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/**/*.test.{ts,tsx}"],
    // Force truecolor so tests can assert the exact Prism colors Ink emits.
    env: { FORCE_COLOR: "3" },
  },
});
