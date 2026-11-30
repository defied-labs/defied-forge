import { type GenerateResult, type Module, generate } from "@defied-forge/generator";
import type { ProjectConfig } from "@defied-forge/stack-config";
import { addonDocker, addonGithubActions, addonVitest } from "./modules/addons";
import { authBetterAuth } from "./modules/auth-better-auth";
import { base } from "./modules/base";
import { dbPostgresDrizzle } from "./modules/db-postgres-drizzle";
import { lintBiome } from "./modules/lint-biome";
import { pmPnpm } from "./modules/pm-pnpm";
import { VERSIONS } from "./versions";

/** Every module, in application order (slot fills follow this order). */
export const MODULES: readonly Module[] = [base, pmPnpm, dbPostgresDrizzle, authBetterAuth, lintBiome, addonDocker, addonGithubActions, addonVitest];

/** The generator wired to this package's modules and versions catalog. Pure: no I/O. */
export function generateProject(config: ProjectConfig): GenerateResult {
  return generate({
    config,
    modules: MODULES,
    versions: VERSIONS,
    placeholders: { biomeVersion: VERSIONS["@biomejs/biome"] },
  });
}

export { PNPM_VERSION, PRISM_CLI_VERSION, PRISM_COMPONENTS, VERSIONS } from "./versions";
