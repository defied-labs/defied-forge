import type { Module } from "@defied-forge/generator";
import { TEMPLATE_FILES } from "../generated/files";
import { README_CI, README_DOCKER, README_TESTS } from "../readme";

/**
 * Docker: production Dockerfile (Next standalone output) + compose.yaml. Its install and build
 * commands are pnpm's, so other package managers stay pending until M3 proves them.
 */
export const addonDocker: Module = {
  id: "addon/docker",
  when: (config) => config.addons.includes("docker") && config.packageManager === "pnpm",
  implements: () => ["addon:docker"],
  files: TEMPLATE_FILES["addon-docker"],
  slots: {
    "next-config": '// Self-contained server in .next/standalone, used by the Dockerfile.\noutput: "standalone",',
    "home-included": '"Dockerfile and compose.yaml",',
    "readme-sections": README_DOCKER,
  },
};

/**
 * GitHub Actions: lint, type check, test, build on every push to main and every PR.
 * `pnpm run --if-present` keeps the workflow valid whichever linter/test addons are on.
 */
export const addonGithubActions: Module = {
  id: "addon/github-actions",
  when: (config) => config.addons.includes("github-actions") && config.packageManager === "pnpm",
  implements: () => ["addon:github-actions"],
  files: TEMPLATE_FILES["addon-github-actions"],
  slots: { "home-included": '"GitHub Actions CI",', "readme-sections": README_CI },
};

/** Vitest: `test` script, config with the app's "@/" alias, and an example test. */
export const addonVitest: Module = {
  id: "addon/vitest",
  when: (config) => config.addons.includes("vitest"),
  implements: () => ["addon:vitest"],
  files: TEMPLATE_FILES["addon-vitest"],
  packageJson: { root: { scripts: { test: "vitest run", "test:watch": "vitest" }, devDependencies: ["vitest"] } },
  slots: { "home-included": '"Vitest unit tests",', "readme-sections": README_TESTS },
};
