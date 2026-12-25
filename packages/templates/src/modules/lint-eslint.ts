import type { Module, PackageFragment, PerWorkspace } from "@defied-forge/generator";
import type { ProjectConfig } from "@defied-forge/stack-config";
import { TEMPLATE_FILES } from "../generated/files";
import { README_ESLINT } from "../readme";
import { UI_GENERATED_PATHS } from "../ui";

const ESLINT_PACKAGES = ["eslint", "eslint-config-next", "eslint-config-prettier", "@eslint/config-helpers"];

/** apps/api runs on Node, not Next: typescript-eslint's recommended rules instead of Next's. */
const hasApiApp = (config: ProjectConfig) => config.layout === "turborepo" && config.backend !== "next";

/**
 * Single layout: one package runs both. Turborepo: ESLint runs in the Next app (its config needs Next's
 * plugins), while the root `lint` runs it through turbo and checks formatting across the whole repository.
 */
function packageJson(config: ProjectConfig): PerWorkspace<PackageFragment> {
  if (config.layout === "turborepo") {
    return {
      root: {
        scripts: { lint: "turbo run lint && prettier --check .", format: "prettier --write ." },
        devDependencies: ["prettier"],
      },
      web: { scripts: { lint: "eslint ." }, devDependencies: ESLINT_PACKAGES },
      ...(hasApiApp(config)
        ? {
            api: {
              scripts: { lint: "eslint ." },
              devDependencies: ["eslint", "typescript-eslint", "eslint-config-prettier", "@eslint/config-helpers"],
            },
          }
        : {}),
    };
  }
  return {
    web: {
      scripts: { lint: "eslint . && prettier --check .", format: "prettier --write . && eslint --fix ." },
      devDependencies: [...ESLINT_PACKAGES, "prettier"],
    },
  };
}

/** ESLint (eslint-config-next: Core Web Vitals + TypeScript) for code, Prettier for formatting. */
export const lintEslint: Module = {
  id: "lint/eslint",
  when: (config) => config.lint === "eslint",
  implements: () => ["lint:eslint"],
  files: (config) => ({
    root: TEMPLATE_FILES["lint-eslint-root"],
    web: TEMPLATE_FILES["lint-eslint"],
    ...(hasApiApp(config) ? { api: TEMPLATE_FILES["lint-eslint-api"] } : {}),
  }),
  packageJson,
  slots: (config) => ({
    "home-included": '"ESLint (Next.js rules) and Prettier",',
    "readme-sections": README_ESLINT(config.ui),
    // The repository's .gitignore (the root, two levels up in a Turborepo), its patterns read from its own folder.
    "eslint-gitignore": `includeIgnoreFile(fileURLToPath(new URL("${config.layout === "turborepo" ? "../../" : "./"}.gitignore", import.meta.url)), { gitignoreResolution: true }),`,
    // Relative to the web app's eslint.config.mjs; each path as a file and as a folder.
    "eslint-ui-ignores": UI_GENERATED_PATHS[config.ui].map((path) => `"${path}",\n"${path}/**",`).join("\n"),
    "prettier-ui-ignores": UI_GENERATED_PATHS[config.ui].map((path) => `**/${path}`).join("\n"),
  }),
};
