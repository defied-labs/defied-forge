import { FLAG_BY_FIELD } from "./resolve";
import { type PackageManager, type ProjectConfig, projectConfigSchema } from "./schema";
import { RUN_DEFAULTS, type RunOptions, runFlags } from "./run";
import { STEPS } from "./steps";

/** How each package manager runs a package without installing it globally. */
export const RUNNER: Readonly<Record<PackageManager, readonly string[]>> = {
  pnpm: ["pnpm", "dlx"],
  // --yes: npm >= 7 otherwise asks "Ok to proceed?" before running an uninstalled package.
  npm: ["npx", "--yes"],
  bun: ["bunx"],
};

export const CLI_PACKAGE = "@defied/forge-cli";

/**
 * Arguments after the package name, with every option explicit so the command is
 * deterministic and never prompts. Validates first: the builder can never
 * hand out a command the CLI would reject.
 */
export function createArgs(config: ProjectConfig, run: RunOptions = RUN_DEFAULTS): string[] {
  const valid = projectConfigSchema.parse(config);
  const flags = STEPS.flatMap((step) => {
    const value = valid[step.field];
    const rendered = Array.isArray(value) ? (value.length > 0 ? value.join(",") : "none") : value;
    return [FLAG_BY_FIELD[step.field], rendered];
  });
  // Run options only when they differ from the defaults: a fully-flagged command never prompts for them.
  return ["create", valid.name, ...flags, ...runFlags(run)];
}

/**
 * The full shell command, e.g. `pnpm dlx @defied/forge-cli create shop --layout single ...`.
 * Every value comes from a closed enum or the restricted project-name pattern,
 * so nothing needs shell quoting on any platform.
 */
export function buildCreateCommand(config: ProjectConfig, run: RunOptions = RUN_DEFAULTS): string {
  return [...RUNNER[config.packageManager], CLI_PACKAGE, ...createArgs(config, run)].join(" ");
}
