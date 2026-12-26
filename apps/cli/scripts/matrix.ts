/**
 * Build matrix: which stacks the scheduled workflows generate and build, and the runner for one shard.
 *
 *   node dist-matrix/matrix.js list --set nightly             -> JSON array of shard indexes (GitHub matrix)
 *   node dist-matrix/matrix.js run --set weekly --shard 3     -> builds every stack of shard 3, sequentially
 *   node dist-matrix/matrix.js stacks --set nightly           -> one line of `forge create` flags per stack
 *
 * The stack list comes from @defied-forge/stack-config, the same source as the CLI and the builder,
 * so a new option can't skip the matrix. Each stack runs test/build.e2e.test.ts with FORGE_BUILD_ARGS.
 */
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  ADDONS,
  type Addon,
  AUTHS,
  BACKENDS,
  createArgs,
  DATABASES,
  LAYOUTS,
  LINTERS,
  PACKAGE_MANAGERS,
  type ProjectConfig,
  projectConfigSchema,
  UI_LIBRARIES,
} from "@defied-forge/stack-config";

type MatrixSet = "nightly" | "weekly";

/** Jobs per set: nightly 100 stacks -> 2 per job; weekly 7200 -> 30 per job (GitHub allows 256 jobs per matrix). */
export const SHARDS: Readonly<Record<MatrixSet, number>> = { nightly: 50, weekly: 240 };

const ADDON_SETS: readonly Addon[][] = Array.from({ length: 2 ** ADDONS.length }, (_, mask) =>
  ADDONS.filter((_addon, bit) => (mask >> bit) & 1),
);

/** The 25 valid layout/backend/database/auth stacks, in a fixed order. */
function stacks(): Pick<ProjectConfig, "layout" | "backend" | "database" | "auth">[] {
  const result: Pick<ProjectConfig, "layout" | "backend" | "database" | "auth">[] = [];
  for (const layout of LAYOUTS)
    for (const backend of BACKENDS)
      for (const database of DATABASES)
        for (const auth of AUTHS) {
          const probe = {
            name: "app",
            layout,
            backend,
            ui: "prism" as const,
            database,
            auth,
            addons: [],
            lint: "biome" as const,
            packageManager: "pnpm" as const,
          };
          if (projectConfigSchema.safeParse(probe).success) result.push({ layout, backend, database, auth });
        }
  return result;
}

/**
 * nightly (100): every stack x every package manager with all addons, linters and UI libraries cycled so each
 * stack sees every linter and both libraries; plus every stack with no addons on pnpm. weekly (7200): every combination.
 */
export function matrixConfigs(set: MatrixSet): ProjectConfig[] {
  const all = stacks();
  if (set === "weekly") {
    return all.flatMap((stack) =>
      UI_LIBRARIES.flatMap((ui) =>
        ADDON_SETS.flatMap((addons) =>
          LINTERS.flatMap((lint) =>
            PACKAGE_MANAGERS.map((packageManager) => ({ name: "app", ...stack, ui, addons, lint, packageManager })),
          ),
        ),
      ),
    );
  }
  return all.flatMap((stack, index) => [
    ...PACKAGE_MANAGERS.map((packageManager, pm) => ({
      name: "app",
      ...stack,
      ui: UI_LIBRARIES[(index + pm) % UI_LIBRARIES.length] ?? "prism",
      addons: [...ADDONS],
      lint: LINTERS[(index + pm) % LINTERS.length] ?? "biome",
      packageManager,
    })),
    {
      name: "app",
      ...stack,
      ui: UI_LIBRARIES[(index + 1) % UI_LIBRARIES.length] ?? "prism",
      addons: [],
      lint: LINTERS[index % LINTERS.length] ?? "biome",
      packageManager: "pnpm" as const,
    },
  ]);
}

/** `forge create` flags for a stack, without the command and name. */
export function stackFlags(config: ProjectConfig): string {
  return createArgs(config).slice(2).join(" ");
}

/**
 * One stack's run: the build test only. pack.e2e doesn't depend on the stack (CI's generate-build job runs it), and it
 * rebuilds dist/ (tsup empties it first), which once deleted the CLI under the next stack's `forge create`.
 */
export const STACK_TEST_ARGS = [
  "exec",
  "vitest",
  "run",
  "--config",
  "vitest.build.config.ts",
  "test/build.e2e.test.ts",
];

/** The auth pages in a browser depend only on the UI library, and CI's two builds have one each: not once per stack. */
export const STACK_TEST_ENV = { FORGE_SKIP_BROWSER: "1" } as const;

function shardOf(set: MatrixSet, shard: number): ProjectConfig[] {
  return matrixConfigs(set).filter((_config, index) => index % SHARDS[set] === shard);
}

function option(args: readonly string[], name: string): string | undefined {
  const index = args.indexOf(`--${name}`);
  return index >= 0 ? args[index + 1] : undefined;
}

function parseSet(value: string | undefined): MatrixSet {
  if (value === "nightly" || value === "weekly") return value;
  throw new Error(`--set must be "nightly" or "weekly" (got ${JSON.stringify(value)})`);
}

/** Builds each stack of the shard through the build test; returns the failed stacks' flags. */
function runShard(set: MatrixSet, shard: number): string[] {
  const cliDir = fileURLToPath(new URL("..", import.meta.url));
  const failed: string[] = [];
  for (const config of shardOf(set, shard)) {
    const flags = stackFlags(config);
    console.log(`\n=== ${set} shard ${shard}: forge create app ${flags}`);
    const result = spawnSync("pnpm", STACK_TEST_ARGS, {
      cwd: cliDir,
      stdio: "inherit",
      env: { ...process.env, FORGE_BUILD_ARGS: flags, ...STACK_TEST_ENV },
      shell: process.platform === "win32",
    });
    if (result.status !== 0) failed.push(flags);
    // A shard builds up to 9 stacks with Docker: drop images and build cache between them so the runner's disk lasts.
    if (process.env.CI) {
      spawnSync("docker", ["image", "prune", "--all", "--force"], { cwd: cliDir, stdio: "ignore" });
      spawnSync("docker", ["builder", "prune", "--all", "--force"], { cwd: cliDir, stdio: "ignore" });
    }
  }
  return failed;
}

function main(argv: readonly string[]): number {
  const [command, ...args] = argv;
  const set = parseSet(option(args, "set"));
  if (command === "list") {
    const shards = Array.from({ length: SHARDS[set] }, (_, shard) => shard).filter(
      (shard) => shardOf(set, shard).length > 0,
    );
    console.log(JSON.stringify(shards));
    return 0;
  }
  if (command === "stacks") {
    for (const config of matrixConfigs(set)) console.log(stackFlags(config));
    return 0;
  }
  if (command === "run") {
    const shard = Number(option(args, "shard"));
    if (!Number.isInteger(shard) || shard < 0 || shard >= SHARDS[set])
      throw new Error(`--shard must be 0..${SHARDS[set] - 1}`);
    const failed = runShard(set, shard);
    console.log(
      failed.length === 0
        ? `\nAll stacks of ${set} shard ${shard} passed.`
        : `\nFailed stacks:\n${failed.map((flags) => `  ${flags}`).join("\n")}`,
    );
    return failed.length === 0 ? 0 : 1;
  }
  throw new Error("Usage: matrix.js <list|stacks|run> --set <nightly|weekly> [--shard N]");
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    console.error((error as Error).message);
    process.exitCode = 1;
  }
}
