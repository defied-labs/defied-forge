import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  ADDONS,
  AUTHS,
  BACKENDS,
  DATABASES,
  DEFAULTS,
  LAYOUTS,
  LINTERS,
  PACKAGE_MANAGERS,
  type ProjectConfig,
  projectConfigSchema,
  UI_LIBRARIES,
} from "@defied-forge/stack-config";
import { BUN_VERSION, generateProject } from "@defied-forge/templates";
import { describe, expect, it, onTestFinished } from "vitest";
import { parse } from "yaml";
import { matrixConfigs, SHARDS, STACK_TEST_ARGS, STACK_TEST_ENV, shardOf, stackFlags } from "../scripts/matrix.js";
import buildConfig from "../vitest.build.config.js";

/** Every config the CLI accepts (names aside), from the option lists and the schema: no help from matrix.ts. */
function acceptedConfigs(): ProjectConfig[] {
  const options = {
    layout: LAYOUTS,
    backend: BACKENDS,
    ui: UI_LIBRARIES,
    database: DATABASES,
    auth: AUTHS,
    addons: Array.from({ length: 2 ** ADDONS.length }, (_, mask) => ADDONS.filter((_addon, bit) => (mask >> bit) & 1)),
    lint: LINTERS,
    packageManager: PACKAGE_MANAGERS,
  };
  const candidates = Object.entries(options).reduce<Record<string, unknown>[]>(
    (partial, [field, values]) => partial.flatMap((config) => values.map((value) => ({ ...config, [field]: value }))),
    [{ name: "app" }],
  );
  return candidates.flatMap((candidate) => projectConfigSchema.safeParse(candidate).data ?? []);
}

/** A stack's choices, one per field and one per addon ("docker=true"), sorted: configs don't share a field order. */
const choices = ({ name: _name, addons, ...fields }: ProjectConfig) =>
  [
    ...Object.entries(fields).map(([field, value]) => `${field}=${value}`),
    ...ADDONS.map((addon) => `${addon}=${addons.includes(addon)}`),
  ].sort();

function triples(config: ProjectConfig): string[] {
  const all = choices(config);
  return all.flatMap((a, i) => all.slice(i + 1).flatMap((b, j) => all.slice(i + j + 2).map((c) => `${a} ${b} ${c}`)));
}

/** What `wanted` has and `built` doesn't, a few at a time: the whole list would drown the message. */
function missing(wanted: Iterable<string>, built: Iterable<string>): string[] {
  const seen = new Set(built);
  return [...new Set(wanted)].filter((item) => !seen.has(item)).slice(0, 20);
}

/** Texts for people and AI agents, put together from every option: nothing runs them. */
const TEXT = /(^|\/)(README\.md|AGENTS\.md|forge\.json)$/;
/** Lists with an entry per option (1440 versions of the home page): no set of stacks has them all, so by line. */
const LIST = /(^|\/)(package\.json|src\/app\/page\.tsx)$/;

const fileVersions = (config: ProjectConfig) =>
  [...generateProject(config).tree]
    .filter(([path]) => !TEXT.test(path))
    .flatMap(([path, content]) =>
      LIST.test(path)
        ? content.split("\n").map((line) => `${path} ${line.trim()}`)
        : [`${path} ${createHash("sha1").update(content).digest("hex")}`],
    );

/**
 * Runs the bundled runner (built by `pnpm test`), with a stand-in for pnpm that notes each stack it is asked to build
 * and fails for `broken`. CI is unset: there the runner also deletes this machine's Docker images.
 */
function runMatrix(args: readonly string[], broken = "") {
  const dir = mkdtempSync(join(tmpdir(), "forge-matrix-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const log = join(dir, "log");
  writeFileSync(log, "");
  writeFileSync(
    join(dir, "pnpm.mjs"),
    `import { appendFileSync } from "node:fs";
const { FORGE_BUILD_ARGS: flags, FORGE_SKIP_BROWSER: skip, LOG, BROKEN } = process.env;
appendFileSync(LOG, JSON.stringify({ flags, skip, args: process.argv.slice(2) }) + "\\n");
process.exit(flags === BROKEN ? 1 : 0);`,
  );
  writeFileSync(join(dir, "pnpm.cmd"), '@node "%~dp0pnpm.mjs" %*\r\n');
  writeFileSync(join(dir, "pnpm"), '#!/bin/sh\nexec node "$(dirname "$0")/pnpm.mjs" "$@"\n', { mode: 0o755 });
  const { CI: _ci, PATH, Path, ...env } = process.env;
  const result = spawnSync(
    process.execPath,
    [fileURLToPath(new URL("../dist-matrix/matrix.js", import.meta.url)), ...args],
    {
      encoding: "utf8",
      env: { ...env, PATH: `${dir}${delimiter}${PATH ?? Path}`, LOG: log, BROKEN: broken },
    },
  );
  const built = readFileSync(log, "utf8").split("\n").filter(Boolean);
  return { ...result, built: built.map((line) => JSON.parse(line) as unknown) };
}

describe("build matrix", () => {
  const nightly = matrixConfigs();
  const accepted = acceptedConfigs();

  it("has distinct stacks the CLI accepts, no more than the 100 a night can take", () => {
    for (const config of nightly) expect(projectConfigSchema.safeParse(config).success).toBe(true);
    expect(new Set(nightly.map(stackFlags)).size).toBe(nightly.length);
    expect(nightly.length).toBeLessThanOrEqual(100);
  });

  it("builds every three choices that can go together, addons on and off included", () => {
    expect(accepted).toHaveLength(7200);
    expect(missing(accepted.flatMap(triples), nightly.flatMap(triples))).toEqual([]);
  });

  // A Dockerfile, a compose file or a CI workflow no night builds is one nobody has ever run.
  it("builds every version of every generated file, and every line of the ones that list the options", () => {
    expect(missing(accepted.flatMap(fileVersions), nightly.flatMap(fileVersions))).toEqual([]);
  }, 60_000);

  // The first tie-break took the first stack: 25 of 60 were the same Prism + Biome project with only Docker on.
  it("uses every UI library, linter, package manager and addon setting in at least a quarter of the stacks", () => {
    const free = [
      ...UI_LIBRARIES.map((value) => `ui=${value}`),
      ...LINTERS.map((value) => `lint=${value}`),
      ...PACKAGE_MANAGERS.map((value) => `packageManager=${value}`),
      ...ADDONS.flatMap((addon) => [`${addon}=true`, `${addon}=false`]),
    ];
    const used = (choice: string) => nightly.filter((config) => choices(config).includes(choice)).length;
    expect(free.filter((choice) => used(choice) < nightly.length / 4)).toEqual([]);
  });

  it("builds the default stack: the one most people get", () => {
    expect(nightly.map(stackFlags)).toContain(stackFlags({ name: "app", ...DEFAULTS, addons: [...DEFAULTS.addons] }));
  });

  it("shards build every stack exactly once, none is empty, and they fit GitHub's 256 jobs", () => {
    expect(SHARDS).toBeLessThanOrEqual(256);
    const shards = Array.from({ length: SHARDS }, (_, shard) => shardOf(nightly, shard).map(stackFlags));
    expect(shards.filter((stacks) => stacks.length === 0)).toEqual([]);
    expect(shards.flat().sort()).toEqual(nightly.map(stackFlags).sort());
  });

  it("list prints every shard, and run builds each stack of its shard, also after one fails, and then exits 1", () => {
    expect(JSON.parse(runMatrix(["list"]).stdout)).toEqual(Array.from({ length: SHARDS }, (_, shard) => shard));
    const last = SHARDS - 1;
    const stacks = shardOf(nightly, last).map(stackFlags);
    const built = stacks.map((flags) => ({ flags, skip: "1", args: STACK_TEST_ARGS }));
    const passed = runMatrix(["run", "--shard", `${last}`]);
    expect(passed.built).toEqual(built);
    expect(passed.status, passed.stderr).toBe(0);
    const failed = runMatrix(["run", "--shard", `${last}`], stacks[0]);
    expect(failed.built).toEqual(built);
    expect(failed.stdout).toContain(`Failed stacks:\n  ${stacks[0]}\n`);
    expect(failed.stdout).not.toContain(`\n  ${stacks[1]}`);
    expect(failed.status).toBe(1);
  }, 60_000);

  it.each(["", "-1", "1.5", "x", `${SHARDS}`])("run refuses --shard %j", (shard) => {
    const { status, stderr, built } = runMatrix(["run", "--shard", shard]);
    expect({ status, stderr: stderr.trim(), built }).toEqual({
      status: 1,
      stderr: `--shard must be 0..${SHARDS - 1}`,
      built: [],
    });
  });

  // 27/12: the last run of all 7200 took 286 hours of runners and found no broken stack.
  it("the workflow runs the matrix every night, Sunday included, and has a job per shard", () => {
    const workflow = parse(
      readFileSync(fileURLToPath(new URL("../../../.github/workflows/matrix.yml", import.meta.url)), "utf8"),
    ) as { on: unknown; jobs: Record<string, { strategy?: unknown; steps: { run?: string }[] }> };
    expect(workflow.on).toEqual({ schedule: [{ cron: "0 3 * * *" }], workflow_dispatch: null });
    const runs = (job: string) => workflow.jobs[job]?.steps.flatMap((step) => step.run ?? []).at(-1);
    expect(runs("plan")).toBe('echo "shards=$(node apps/cli/dist-matrix/matrix.js list)" >> "$GITHUB_OUTPUT"');
    expect(runs("build")).toBe(`node apps/cli/dist-matrix/matrix.js run --shard \${{ matrix.shard }}`);
    expect(workflow.jobs.build?.strategy).toEqual({
      "fail-fast": false,
      matrix: { shard: `\${{ fromJSON(needs.plan.outputs.shards) }}` },
    });
    // Nothing that skips the night or paints a red one green.
    const parts = Object.values(workflow.jobs).flatMap((job) => [job, ...job.steps]);
    expect(parts.filter((part) => "if" in part || "continue-on-error" in part)).toEqual([]);
  });

  it("the workflow installs the bun version generated projects pin", () => {
    const workflow = readFileSync(
      fileURLToPath(new URL("../../../.github/workflows/matrix.yml", import.meta.url)),
      "utf8",
    );
    expect(workflow).toContain(`bun-version: ${BUN_VERSION}`);
  });

  // 25/12: a type error in the NestJS template reached main, because CI built only the default stack. The whole command
  // and triggers are compared: a filter that matches nothing exits 0, and `|| true` or continue-on-error hides a failure.
  it("CI builds a turborepo + NestJS stack on every push and PR, one of the nightly ones", () => {
    const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), "utf8");
    const { name } = JSON.parse(read("../package.json")) as { name: string };
    const ci = parse(read("../../../.github/workflows/ci.yml")) as {
      on: unknown;
      jobs: Record<string, { steps: { run?: string; env?: Record<string, string> }[] }>;
    };
    const branches = ["main", "master"];
    expect(ci.on).toEqual({ push: { branches }, pull_request: { branches } });
    const always = (part: object) => !["if", "needs", "continue-on-error"].some((key) => key in part);
    const stacks = Object.values(ci.jobs)
      .filter(always)
      .flatMap((job) => job.steps)
      .filter((step) => always(step) && step.run === `pnpm --filter ${name} test:build test/build.e2e.test.ts`)
      .map((step) => step.env?.FORGE_BUILD_ARGS ?? "");
    const nightly = matrixConfigs().map(stackFlags);
    for (const stack of stacks) expect(nightly).toContain(stack);
    expect(stacks).toContainEqual(expect.stringMatching(/--layout turborepo --backend nestjs .*--auth better-auth/));
  });

  // The matrix skips the browser tests, so CI's own builds must run them, with each UI library.
  it("clicks through the auth pages of every UI library on every PR: only the matrix skips the browser", () => {
    expect(STACK_TEST_ENV).toEqual({ FORGE_SKIP_BROWSER: "1" });
    const workflows = new URL("../../../.github/workflows/", import.meta.url);
    const sources = readdirSync(workflows).map((file) => readFileSync(new URL(file, workflows), "utf8"));
    for (const source of sources) expect(source).not.toContain("FORGE_SKIP_BROWSER");
    const ci = readFileSync(new URL("ci.yml", workflows), "utf8");
    const built = [DEFAULTS.ui, ...[...ci.matchAll(/--ui (\w+)/g)].map((match) => match[1])];
    expect([...new Set(built)].sort()).toEqual([...UI_LIBRARIES].sort());
  });

  it("never runs a test that rebuilds dist/ next to a stack's forge create", () => {
    // Each stack runs the build test alone; pack.e2e (which rebuilds dist/) is CI's generate-build job.
    expect(STACK_TEST_ARGS.at(-1)).toBe("test/build.e2e.test.ts");
    // And when both run together (test:build), never at the same time.
    expect(buildConfig.test?.fileParallelism).toBe(false);
  });
});
