import type { Module } from "@defied-forge/generator";
import { TEMPLATE_FILES } from "../generated/files";
import { README_LINT } from "../readme";

/** Biome: lint + format + import sorting. Prism's vendored components are excluded (prism sync rewrites them). */
export const lintBiome: Module = {
  id: "lint/biome",
  when: (config) => config.lint === "biome",
  implements: () => ["lint:biome"],
  files: TEMPLATE_FILES["lint-biome"],
  slots: { "home-included": '"Biome lint and format",', "readme-sections": README_LINT },
  packageJson: {
    root: {
      scripts: { lint: "biome check .", format: "biome check --write ." },
      devDependencies: ["@biomejs/biome"],
    },
  },
};
