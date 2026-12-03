import type { Module, PackageFragment } from "@defied-forge/generator";
import type { PackageManager, ProjectConfig } from "@defied-forge/stack-config";
import { TEMPLATE_FILES } from "../generated/files";
import { README_TURBOREPO } from "../readme";
import { BUN_VERSION, NPM_VERSION, PNPM_VERSION } from "../versions";

/** Turborepo resolves workspaces through the package manager, so it requires "packageManager" for every one of them. */
const PACKAGE_MANAGER_FIELD: Readonly<Record<PackageManager, string>> = {
  pnpm: `pnpm@${PNPM_VERSION}`,
  npm: `npm@${NPM_VERSION}`,
  bun: `bun@${BUN_VERSION}`,
};

/** next.config.ts in apps/web: Next only reads .env from its own folder, and the repository has one at the root. */
const ROOT_ENV = `
// One .env for the whole repository: every app loads it from the root (CI and Docker set the variables instead).
try {
  process.loadEnvFile(new URL("../../.env", import.meta.url));
} catch {
  // No .env file: use the environment as is.
}`;

function rootPackage(config: ProjectConfig): PackageFragment {
  const database = config.database !== "none";
  return {
    scripts: {
      dev: "turbo run dev",
      build: "turbo run build",
      start: "turbo run start",
      "check-types": "turbo run check-types",
      ...(config.addons.includes("vitest") ? { test: "turbo run test" } : {}),
      ...(database
        ? {
            "db:push": "turbo run db:push",
            "db:generate": "turbo run db:generate",
            "db:migrate": "turbo run db:migrate",
            "db:studio": "turbo run db:studio",
          }
        : {}),
    },
    devDependencies: ["turbo"],
    fields: {
      packageManager: PACKAGE_MANAGER_FIELD[config.packageManager],
      // pnpm reads its workspaces from pnpm-workspace.yaml instead (layoutTurborepoPnpm).
      ...(config.packageManager === "pnpm" ? {} : { workspaces: ["apps/*", "packages/*"] }),
    },
  };
}

/**
 * Turborepo: the Next.js app in apps/web (every web module writes there), an API server in apps/api
 * when the backend runs on its own, and root scripts that run each task across them.
 */
export const layoutTurborepo: Module = {
  id: "layout/turborepo",
  when: (config) => config.layout === "turborepo",
  implements: () => ["layout:turborepo"],
  files: { root: TEMPLATE_FILES["layout-turborepo"] },
  packageJson: (config) => ({ root: rootPackage(config) }),
  slots: {
    "next-config-preamble": ROOT_ENV,
    gitignore: "# Turborepo cache\n.turbo",
    "home-included": '"Turborepo monorepo (apps/*)",',
    "readme-sections": README_TURBOREPO,
  },
};

/** pnpm's workspace file (npm and bun use "workspaces" in package.json). */
export const layoutTurborepoPnpm: Module = {
  id: "layout/turborepo-pnpm",
  when: (config) => config.layout === "turborepo" && config.packageManager === "pnpm",
  implements: () => [],
  files: { root: TEMPLATE_FILES["layout-turborepo-pnpm"] },
};
