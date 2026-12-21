import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { minVersion, satisfies } from "semver";
import { describe, expect, it } from "vitest";
import { BUNDLED } from "../scripts/bundled";

type Manifest = {
  name?: string;
  version?: string;
  engines?: { node?: string };
  dependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
};

const root = join(import.meta.dirname, "..");
const readManifest = (dir: string): Manifest => JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as Manifest;
const cli = readManifest(root);

/**
 * Every package the CLI loads at runtime: BUNDLED's installed closure, the same walk THIRD_PARTY_LICENSES.md uses
 * (scripts/third-party-licenses.mjs). test/bundle.test.ts checks it equals what tsup actually bundled.
 */
const { bundledClosure } = (await import(
  pathToFileURL(join(root, "..", "..", "scripts", "third-party-licenses.mjs")).href
)) as { bundledClosure: (cliDir: string) => Map<string, Manifest> };
const runtimeClosure = () => bundledClosure(root);

/** pnpm-workspace.yaml's `catalog:` entries (one `name: range` per line, two-space indented). */
const catalog = Object.fromEntries(
  [
    ...(
      /^catalog:\n((?: {2}.+\n)+)/m.exec(readFileSync(join(root, "..", "..", "pnpm-workspace.yaml"), "utf8"))?.[1] ?? ""
    ).matchAll(/^ {2}("?)([^":]+)\1: (.+)$/gm),
  ].map((match) => [match[2], match[3]?.trim()]),
);

describe("bundled packages", () => {
  // A range would let a lockfile refresh bring a new patch into dist/ unnoticed: bundle.test proves the set of
  // packages, not their versions. Bumping one is an explicit edit (and its licence is checked again).
  it.each(BUNDLED)("%s is pinned to the exact version installed", (name) => {
    const declared = cli.devDependencies?.[name] ?? "";
    const range = declared === "catalog:" ? (catalog[name] ?? "") : declared;
    const installed = readManifest(join(root, "node_modules", name)).version;
    expect(range, `${name}: ${declared}`).toBe(installed);
  });
});

describe("published package.json (@defied/forge-cli)", () => {
  // The oldest Node the CLI accepts must run every package it loads: npm only warns on engines, so a lower minimum
  // means failures at runtime instead of a clear "unsupported Node" warning at install.
  it("engines.node is never lower than any runtime package's", () => {
    const minimum = minVersion(cli.engines?.node ?? "");
    expect(minimum, "engines.node").not.toBeNull();
    const closure = runtimeClosure();
    expect(closure.size).toBeGreaterThan(BUNDLED.length);
    const unsupported = [...closure.values()].flatMap(({ name, version, engines }) =>
      engines?.node && minimum && !satisfies(minimum, engines.node) ? [`${name}@${version} (${engines.node})`] : [],
    );
    expect(unsupported).toEqual([]);
  });

  // Bundled, not installed: npm, pnpm, yarn and bun all run exactly the versions the tests ran.
  it("has no runtime dependencies; every bundled package is a devDependency", () => {
    expect(cli.dependencies).toBeUndefined();
    expect(cli.optionalDependencies).toBeUndefined();
    for (const name of BUNDLED) expect(cli.devDependencies?.[name], name).toBeDefined();
  });

  // The CLI's palette comes from @defied-forge/cli-ui and @defied-forge/brand, bundled by tsup with prism-tokens: the
  // CLI's own prism-tokens must be the version they are tested with, or dist/ carries two copies that can disagree.
  it.each(["cli-ui", "brand"])("bundles the prism-tokens version %s is tested with", (name) => {
    const workspacePackage = readManifest(join(root, "..", "..", "packages", name));
    expect(cli.devDependencies?.["@defied/prism-tokens"]).toBe(workspacePackage.dependencies?.["@defied/prism-tokens"]);
  });
});
