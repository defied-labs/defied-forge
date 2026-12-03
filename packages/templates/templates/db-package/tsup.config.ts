import { defineConfig } from "tsup";

// Built to dist/ (JavaScript + types): every app imports this package, and Node can't run TypeScript
// from node_modules. Drivers stay external (they're dependencies, installed next to it).
// `dev` (--watch) rebuilds over the existing dist/ instead of cleaning it: the apps are already importing it.
export default defineConfig((options) => ({
  entry: ["src/index.ts", "src/schema.ts"],
  format: "esm",
  dts: true,
  clean: !options.watch,
  target: "node22",
}));
