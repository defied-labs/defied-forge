import type { Module } from "@defied-forge/generator";
import { TEMPLATE_FILES } from "../generated/files";
import { readmeBiome } from "../readme";
import { uiGeneratedPaths } from "../ui";

/**
 * NestJS: parse parameter decorators (@Body, @Param), and keep injected classes as value imports in apps/api.
 * Biome's `import type` fix would erase them, and Nest's dependency injection reads them at runtime.
 */
const NEST_BIOME = `"javascript": { "parser": { "unsafeParameterDecoratorsEnabled": true } },
"overrides": [
  {
    "includes": ["apps/api/**"],
    "linter": { "rules": { "style": { "useImportType": "off" } } }
  }
],`;

/** Biome: lint + format + import sorting. Prism's vendored components are excluded (prism sync rewrites them). */
export const lintBiome: Module = {
  id: "lint/biome",
  when: (config) => config.lint === "biome",
  implements: () => ["lint:biome"],
  files: { root: TEMPLATE_FILES["lint-biome"] },
  slots: (config) => ({
    "home-included": '"Biome lint and format",',
    "readme-sections": readmeBiome(config),
    "biome-ui-ignores": uiGeneratedPaths(config)
      .map((path) => `"!${path}",`)
      .join("\n"),
    ...(config.backend === "nestjs" ? { "biome-extra": NEST_BIOME } : {}),
  }),
  packageJson: {
    root: {
      scripts: { lint: "biome check .", format: "biome check --write ." },
      devDependencies: ["@biomejs/biome"],
    },
  },
};
