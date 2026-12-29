/**
 * Build matrix: which stacks the nightly workflow generates and builds, and the runner for one shard.
 *
 *   node dist-matrix/matrix.js list            -> JSON array of shard indexes (GitHub matrix)
 *   node dist-matrix/matrix.js run --shard 3   -> builds every stack of shard 3, one after the other
 *   node dist-matrix/matrix.js stacks          -> one line of `forge create` flags per stack
 *
 * The options come from @defied-forge/stack-config, the same source as the CLI and the builder,
 * so a new one can't skip the matrix. Each stack runs test/build.e2e.test.ts with FORGE_BUILD_ARGS.
 */
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  ADDONS,
  AUTHS,
  BACKENDS,
  createArgs,
  DATABASES,
  DEFAULTS,
  LAYOUTS,
  LINTERS,
  PACKAGE_MANAGERS,
  type ProjectConfig,
  projectConfigSchema,
  UI_LIBRARIES,
} from "@defied-forge/stack-config";

/** Jobs per night: two stacks each. */
export const SHARDS = 31;

/** Every config the CLI accepts, in a fixed order. */
function acceptedConfigs(): ProjectConfig[] {
  const addonSets = Array.from({ length: 2 ** ADDONS.length }, (_, mask) =>
    ADDONS.filter((_addon, bit) => (mask >> bit) & 1),
  );
  const candidates = LAYOUTS.flatMap((layout) =>
    BACKENDS.flatMap((backend) =>
      DATABASES.flatMap((database) => AUTHS.map((auth) => ({ name: "app", layout, backend, database, auth }))),
    ),
  ).flatMap((stack) =>
    UI_LIBRARIES.flatMap((ui) =>
      addonSets.flatMap((addons) =>
        LINTERS.flatMap((lint) =>
          PACKAGE_MANAGERS.map((packageManager) => ({ ...stack, ui, addons, lint, packageManager })),
        ),
      ),
    ),
  );
  return candidates.filter((candidate) => projectConfigSchema.safeParse(candidate).success);
}

/** The stack's choices, in one field order for every config: "layout=single", ..., "docker=true". */
function choices({ layout, backend, database, auth, ui, lint, packageManager, addons }: ProjectConfig): string[] {
  const has = ADDONS.map((addon) => [addon, addons.includes(addon)]);
  return [...Object.entries({ layout, backend, database, auth, ui, lint, packageManager }), ...has].map(
    ([field, value]) => `${field}=${value}`,
  );
}

/**
 * What building this stack proves: each three of its choices (options and addons, on or off) work together. Most
 * generated files depend on three choices at most. These depend on more, so each version of them counts too:
 * the Docker files (layout, backend, database, package manager), the CI workflow (linter, package manager, Vitest)
 * and .env.example (layout, backend, database, auth). A test compares the night's stacks with the generated files.
 */
function goals(config: ProjectConfig): string[] {
  const { layout, backend, database, auth, lint, packageManager, addons } = config;
  const all = choices(config);
  const triples = all.flatMap((a, i) =>
    all.slice(i + 1).flatMap((b, j) => all.slice(i + j + 2).map((c) => `${a} ${b} ${c}`)),
  );
  return [
    ...triples,
    `env: ${layout} ${backend} ${database} ${auth}`,
    ...(addons.includes("docker") ? [`docker: ${layout} ${backend} ${database} ${packageManager}`] : []),
    ...(addons.includes("github-actions") ? [`ci: ${lint} ${packageManager} ${addons.includes("vitest")}`] : []),
  ];
}

/** Built every night whatever they add: the default stack, and the other one CI builds on every PR. */
const ALWAYS: readonly ProjectConfig[] = [
  { name: "app", ...DEFAULTS, addons: [...DEFAULTS.addons] },
  {
    name: "app",
    layout: "turborepo",
    backend: "nestjs",
    ui: "shadcn",
    database: "postgres-drizzle",
    auth: "better-auth",
    addons: [...ADDONS],
    lint: "biome",
    packageManager: "npm",
  },
];

/** The items with the highest score, in their order. */
function highest<T>(items: readonly T[], score: (item: T) => number): T[] {
  const scores = items.map(score);
  const top = Math.max(...scores);
  return items.filter((_item, index) => scores[index] === top);
}

/**
 * The night's stacks: ALWAYS, then whichever stack reaches the most goals not reached yet, until none is left. In a tie,
 * the one whose choices were used least, then the first: always the same list, as each shard's job works it out alone.
 */
export function matrixConfigs(): ProjectConfig[] {
  const candidates = acceptedConfigs().map((config) => ({ config, goals: goals(config) }));
  const open = new Set(candidates.flatMap((candidate) => candidate.goals));
  const uses = new Map<string, number>();
  const picked: ProjectConfig[] = [];
  const pick = (config: ProjectConfig) => {
    picked.push(config);
    for (const goal of goals(config)) open.delete(goal);
    for (const choice of choices(config)) uses.set(choice, (uses.get(choice) ?? 0) + 1);
  };
  for (const config of ALWAYS) pick(config);
  while (open.size > 0) {
    const tied = highest(candidates, (candidate) => candidate.goals.filter((goal) => open.has(goal)).length);
    const [best] = highest(tied, ({ config }) =>
      choices(config).reduce((score, choice) => score - (uses.get(choice) ?? 0), 0),
    );
    if (best === undefined) throw new Error("no stack reaches the goals left");
    pick(best.config);
  }
  return picked;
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

export function shardOf(stacks: readonly ProjectConfig[], shard: number): ProjectConfig[] {
  return stacks.filter((_config, index) => index % SHARDS === shard);
}

function option(args: readonly string[], name: string): string | undefined {
  const index = args.indexOf(`--${name}`);
  return index >= 0 ? args[index + 1] : undefined;
}

/** Builds each stack of the shard through the build test; returns the failed stacks' flags. */
function runShard(shard: number): string[] {
  const cliDir = fileURLToPath(new URL("..", import.meta.url));
  const failed: string[] = [];
  for (const config of shardOf(matrixConfigs(), shard)) {
    const flags = stackFlags(config);
    console.log(`\n=== shard ${shard}: forge create app ${flags}`);
    const result = spawnSync("pnpm", STACK_TEST_ARGS, {
      cwd: cliDir,
      stdio: "inherit",
      env: { ...process.env, FORGE_BUILD_ARGS: flags, ...STACK_TEST_ENV },
      shell: process.platform === "win32",
    });
    if (result.status !== 0) failed.push(flags);
    // Drop images and build cache between stacks so the runner's disk lasts.
    if (process.env.CI) {
      spawnSync("docker", ["image", "prune", "--all", "--force"], { cwd: cliDir, stdio: "ignore" });
      spawnSync("docker", ["builder", "prune", "--all", "--force"], { cwd: cliDir, stdio: "ignore" });
    }
  }
  return failed;
}

function main(argv: readonly string[]): number {
  const [command, ...args] = argv;
  if (command === "list") {
    console.log(JSON.stringify(Array.from({ length: SHARDS }, (_, shard) => shard)));
    return 0;
  }
  if (command === "stacks") {
    for (const config of matrixConfigs()) console.log(stackFlags(config));
    return 0;
  }
  if (command === "run") {
    // `||`: an empty value would be shard 0.
    const shard = Number(option(args, "shard") || Number.NaN);
    if (!Number.isInteger(shard) || shard < 0 || shard >= SHARDS) throw new Error(`--shard must be 0..${SHARDS - 1}`);
    const failed = runShard(shard);
    console.log(
      failed.length === 0
        ? `\nAll stacks of shard ${shard} passed.`
        : `\nFailed stacks:\n${failed.map((flags) => `  ${flags}`).join("\n")}`,
    );
    return failed.length === 0 ? 0 : 1;
  }
  throw new Error("Usage: matrix.js <list|stacks|run --shard N>");
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    console.error((error as Error).message);
    process.exitCode = 1;
  }
}
