import { type GenerateResult, generate, type Module } from "@defied-forge/generator";
import type { ProjectConfig } from "@defied-forge/stack-config";
import { addonAgentRules, addonDocker, addonGithubActions, addonVitest } from "./modules/addons";
import { authBetterAuth, authSchemaPg, authSchemaSqlite } from "./modules/auth-better-auth";
import { backendHono, backendHonoServer, backendNestjs, backendNext } from "./modules/backends";
import { base } from "./modules/base";
import { dbPostgresDrizzle } from "./modules/db-postgres-drizzle";
import { dbSqliteDrizzle } from "./modules/db-sqlite-drizzle";
import { layoutTurborepo, layoutTurborepoPnpm } from "./modules/layout-turborepo";
import { lintBiome } from "./modules/lint-biome";
import { lintEslint } from "./modules/lint-eslint";
import { pmBun, pmNpm } from "./modules/pm-npm-bun";
import { pmPnpm } from "./modules/pm-pnpm";
import { uiPrism } from "./modules/ui-prism";
import { uiShadcn } from "./modules/ui-shadcn";
import { VERSIONS } from "./versions";

/** Every module, in application order (slot fills follow this order). */
export const MODULES: readonly Module[] = [
  base,
  uiPrism,
  uiShadcn,
  layoutTurborepo,
  layoutTurborepoPnpm,
  backendNext,
  backendHono,
  backendHonoServer,
  backendNestjs,
  pmPnpm,
  pmNpm,
  pmBun,
  dbPostgresDrizzle,
  dbSqliteDrizzle,
  authBetterAuth,
  authSchemaPg,
  authSchemaSqlite,
  lintBiome,
  lintEslint,
  addonDocker,
  addonGithubActions,
  addonVitest,
  addonAgentRules,
];

/** The generator wired to this package's modules and versions catalog. Pure: no I/O. */
export function generateProject(config: ProjectConfig): GenerateResult {
  return generate({
    config,
    modules: MODULES,
    versions: {
      ...VERSIONS,
      // The shared database package (packages/db): pnpm and bun link it with workspace:*, npm with any version.
      "@repo/db": config.packageManager === "npm" ? "*" : "workspace:*",
    },
    placeholders: {
      biomeVersion: VERSIONS["@biomejs/biome"],
      // From src/lib/ in the web app to the repository's package.json (the project name lives there).
      rootPackageJson: config.layout === "turborepo" ? "../../../../package.json" : "../../package.json",
      // drizzle.config.ts: the repository's .env and the schema, from the app root or from packages/db.
      dotenvPath: config.layout === "turborepo" && config.database !== "none" ? "../../.env" : ".env",
      drizzleSchema:
        config.layout === "turborepo" && config.database !== "none" ? "./src/schema.ts" : "./src/db/schema.ts",
    },
  });
}

export { POSTGRES_APP_ROLE_SQL } from "./modules/db-postgres-drizzle";
export { PACKAGE_MANAGERS, type PackageManagerProfile } from "./package-managers";
export {
  BUN_VERSION,
  NPM_VERSION,
  PNPM_VERSION,
  PRISM_CLI_VERSION,
  PRISM_COMPONENTS,
  SHADCN_CLI_VERSION,
  SHADCN_COMPONENTS,
  VERSIONS,
} from "./versions";
