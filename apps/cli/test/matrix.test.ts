import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { ADDONS, LINTERS, PACKAGE_MANAGERS, projectConfigSchema } from "@defied-forge/stack-config";
import { BUN_VERSION } from "@defied-forge/templates";
import { describe, expect, it } from "vitest";
import { matrixConfigs, SHARDS, STACK_TEST_ARGS, stackFlags } from "../scripts/matrix.js";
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

  it("never runs a test that rebuilds dist/ next to a stack's forge create", () => {
    // Each stack runs the build test alone; pack.e2e (which rebuilds dist/) is CI's generate-build job.
    expect(STACK_TEST_ARGS.at(-1)).toBe("test/build.e2e.test.ts");
    // And when both run together (test:build), never at the same time.
    expect(buildConfig.test?.fileParallelism).toBe(false);
  });
});
