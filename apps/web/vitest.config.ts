import { fileURLToPath } from "node:url";
import { fumadocsMdx } from "fumadocs-mdx/vite";
import { defineConfig } from "vitest/config";

export default defineConfig({
  // Compiles `defineDocs` in lib/source.ts, so tests read the real docs pages.
  plugins: [fumadocsMdx({ index: false })],
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    environment: "jsdom",
    include: ["test/**/*.test.{ts,tsx}"],
    setupFiles: ["./test/setup.ts"],
  },
});
