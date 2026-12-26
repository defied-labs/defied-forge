import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  ADDONS,
  DEFAULTS,
  LINTERS,
  PACKAGE_MANAGERS,
  projectConfigSchema,
  UI_LIBRARIES,
} from "@defied-forge/stack-config";
import { BUN_VERSION } from "@defied-forge/templates";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { matrixConfigs, SHARDS, STACK_TEST_ARGS, STACK_TEST_ENV, stackFlags } from "../scripts/matrix.js";
import buildConfig from "../vitest.build.config.js";

const stackKey = (config: { layout: string; backend: string; database: string; auth: string }) =>
  [config.layout, config.backend, config.database, config.auth].join("/");

describe("build matrix", () => {
  it("weekly is every one of the 7200 combinations, each valid and distinct", () => {
    const weekly = matrixConfigs("weekly");
    expect(weekly).toHaveLength(7200);
    expect(new Set(weekly.map(stackFlags)).size).toBe(7200);
    for (const config of weekly) expect(projectConfigSchema.safeParse(config).success).toBe(true);
  });

  it("nightly has 100 stacks: all 25 stacks x 3 package managers with every addon, plus each stack bare", () => {
    const nightly = matrixConfigs("nightly");
    expect(nightly).toHaveLength(100);
    for (const config of nightly) expect(projectConfigSchema.safeParse(config).success).toBe(true);
    const full = nightly.filter((config) => config.addons.length === ADDONS.length);
    expect(new Set(full.map((config) => `${stackKey(config)}:${config.packageManager}`)).size).toBe(
      25 * PACKAGE_MANAGERS.length,
    );
    expect(new Set(nightly.filter((config) => config.addons.length === 0).map(stackKey)).size).toBe(25);
    // Every stack is built with every linter at least once a night.
    const lintersPerStack = new Map<string, Set<string>>();
    for (const config of nightly)
      lintersPerStack.set(stackKey(config), (lintersPerStack.get(stackKey(config)) ?? new Set()).add(config.lint));
    for (const linters of lintersPerStack.values()) expect(linters.size).toBe(LINTERS.length);
  });

  it("shards cover every stack exactly once and fit GitHub's 256-job matrix limit", () => {
    for (const set of ["nightly", "weekly"] as const) {
      expect(SHARDS[set]).toBeLessThanOrEqual(256);
      const configs = matrixConfigs(set);
      const covered = Array.from({ length: SHARDS[set] }, (_, shard) =>
        configs.filter((_config, index) => index % SHARDS[set] === shard),
      ).flat();
      expect(covered).toHaveLength(configs.length);
    }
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
    const nightly = matrixConfigs("nightly").map(stackFlags);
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
