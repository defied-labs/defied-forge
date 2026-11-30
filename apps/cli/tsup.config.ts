import { readFileSync } from "node:fs";
import { defineConfig } from "tsup";

const { version } = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")) as { version: string };

export default defineConfig({
  entry: ["src/index.ts"],
  format: "esm",
  platform: "node",
  target: "node22",
  clean: true,
  // The design system is a private workspace package: inline it so `@defied/forge-cli` installs alone.
  noExternal: [/^@defied-forge\//],
  banner: { js: "#!/usr/bin/env node" },
  define: { __DEFIED_VERSION__: JSON.stringify(version) },
});
