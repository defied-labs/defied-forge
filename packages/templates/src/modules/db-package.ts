import type { Files, PackageFragment, PerWorkspace } from "@defied-forge/generator";
import type { ProjectConfig } from "@defied-forge/stack-config";
import { TEMPLATE_FILES } from "../generated/files";

/**
 * In a Turborepo the database is a shared package (packages/db, `@repo/db`) that the web app and the API
 * server both import; in a single app it lives in the app's src/db/. Database and auth modules place their
 * files and dependencies through these helpers.
 */
export const usesDbPackage = (config: ProjectConfig) => config.layout === "turborepo" && config.database !== "none";

/** `src/db/<file>` -> `src/<file>` inside packages/db. */
function toPackagePaths(files: Files): Files {
  return Object.fromEntries(Object.entries(files).map(([path, content]) => [path.replace(/^src\/db\//, "src/"), content]));
}

/** Database files (schema, auth tables...): the app's src/db/, or packages/db/src/. */
export function inDatabase(config: ProjectConfig, files: Files): PerWorkspace<Files> {
  return usesDbPackage(config) ? { db: toPackagePaths(files) } : { web: files };
}

/** The database module's own files, plus the package's build config when it is packages/db. */
export function databaseFiles(config: ProjectConfig, files: Files): PerWorkspace<Files> {
  return usesDbPackage(config) ? { db: { ...toPackagePaths(files), ...TEMPLATE_FILES["db-package"] } } : { web: files };
}

/** package.json for the database: scripts and drivers in the app (single) or in @repo/db, which the web app then depends on. */
export function databasePackageJson(config: ProjectConfig, fragment: Required<Pick<PackageFragment, "scripts" | "dependencies" | "devDependencies">>): PerWorkspace<PackageFragment> {
  if (!usesDbPackage(config)) return { web: fragment };
  return {
    db: {
      fields: {
        type: "module",
        exports: {
          ".": { types: "./dist/index.d.ts", default: "./dist/index.js" },
          "./schema": { types: "./dist/schema.d.ts", default: "./dist/schema.js" },
        },
      },
      // dev: schema edits reach the running apps (turbo's dev only builds dependencies once, before starting).
      scripts: { build: "tsup", dev: "tsup --watch", "check-types": "tsc --noEmit", ...fragment.scripts },
      dependencies: fragment.dependencies,
      devDependencies: [...fragment.devDependencies, "tsup", "typescript", "@types/node"],
    },
    web: { dependencies: ["@repo/db"] },
  };
}
