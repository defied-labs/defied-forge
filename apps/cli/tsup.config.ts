import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Options } from "tsup";
import { BUNDLE_INPUTS, BUNDLED_PATTERN } from "./scripts/bundled";

const { version } = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")) as { version: string };

type EsbuildPlugin = NonNullable<Options["esbuildPlugins"]>[number];

/**
 * Ink's React DevTools support, off in the published CLI. With DEV=true Ink imports ./devtools.js (and the optional
 * react-devtools-core) and reads `../package.json` next to its own files: bundled, that path is outside any package.
 * Its `process.env["DEV"] === "true"` checks become `false`, and the bridge is replaced with an empty module.
 */
const inkWithoutDevtools: EsbuildPlugin = {
  name: "ink-without-devtools",
  setup(build) {
    const devCheck = /process\.env(?:\.DEV|\[\s*(["'])DEV\1\s*\])\s*===\s*(["'])true\2/g;
    build.onLoad({ filter: /[\\/]ink[\\/]build[\\/][^\\/]+\.js$/ }, (args) => {
      const source = readFileSync(args.path, "utf8");
      const contents = source.replace(devCheck, "false");
      if (/reconciler\.js$/.test(args.path) && contents === source)
        throw new Error(`${args.path}: Ink's DEV check changed form; update tsup.config.ts`);
      if (/process\.env(?:\.DEV\b|\[\s*["']DEV["'])/.test(contents))
        throw new Error(`${args.path}: an Ink DEV check was left in place; update tsup.config.ts`);
      return { contents, loader: "js", resolveDir: dirname(args.path) };
    });
    build.onResolve({ filter: /^\.\/devtools\.js$/ }, (args) =>
      /[\\/]ink[\\/]build[\\/]/.test(args.importer)
        ? { path: "ink-devtools", namespace: "no-ink-devtools" }
        : undefined,
    );
    build.onLoad({ filter: /.*/, namespace: "no-ink-devtools" }, () => ({ contents: "export {};", loader: "js" }));
  },
};

/** Writes the bundle's input files (BUNDLE_INPUTS, outside dist/): tests derive the bundled npm packages from it. */
const bundleInputs: EsbuildPlugin = {
  name: "bundle-inputs",
  setup(build) {
    build.initialOptions.metafile = true;
    build.onEnd((result) => {
      if (!result.metafile) return;
      const file = fileURLToPath(new URL(BUNDLE_INPUTS, import.meta.url));
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, `${JSON.stringify(Object.keys(result.metafile.inputs).sort(), null, 2)}\n`);
    });
  },
};

export default defineConfig([
  {
    entry: ["src/index.ts"],
    format: "esm",
    platform: "node",
    target: "node22",
    clean: true,
    // Everything the CLI loads is inlined: the private @defied-forge/* workspace packages and the runtime packages
    // (scripts/bundled.ts), so `@defied/forge-cli` installs nothing and runs the exact versions it was tested with.
    noExternal: [/^@defied-forge\//, BUNDLED_PATTERN],
    // Not minified on purpose: we didn't want to make another black box (README, "How it ships").
    esbuildPlugins: [inkWithoutDevtools, bundleInputs],
    // One file: Ink's dynamic import of its (stubbed) devtools bridge would otherwise become a separate chunk.
    splitting: false,
    // React picks its production build from NODE_ENV at runtime; fix it at build time so only that build ships.
    define: { __DEFIED_VERSION__: JSON.stringify(version), "process.env.NODE_ENV": JSON.stringify("production") },
    // CommonJS packages (react, react-reconciler, signal-exit...) require Node builtins: esbuild's ESM output only
    // supports that through a real `require`.
    banner: {
      js: [
        "#!/usr/bin/env node",
        'import { createRequire as __forgeCreateRequire } from "node:module";',
        "const require = __forgeCreateRequire(import.meta.url);",
      ].join("\n"),
    },
  },
  {
    // The build-matrix runner for CI (scripts/matrix.ts). Outside dist/, so it never ships in the npm package.
    entry: { matrix: "scripts/matrix.ts" },
    outDir: "dist-matrix",
    format: "esm",
    platform: "node",
    target: "node22",
    clean: true,
    noExternal: [/^@defied-forge\//],
  },
]);
