import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { isBuiltin } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { BUNDLE_INPUTS } from "../scripts/bundled";
import { distSpecifiers } from "./dist-imports";

/**
 * What tsup actually put into dist/index.js (`pnpm test` runs tsup first): the build's inputs (BUNDLE_INPUTS, written
 * by tsup.config.ts) and the built file itself. Fast and offline.
 * FORGE_PACKAGE_DIR=.release/package checks the staged package's dist/ instead (release.yml's build-cli job, after
 * `publish-cli.mjs --pack`, without building again): the bytes that get published.
 */

const CLI = join(import.meta.dirname, "..");
const PACKAGE_DIR = process.env.FORGE_PACKAGE_DIR ? resolve(CLI, "..", "..", process.env.FORGE_PACKAGE_DIR) : CLI;
const DIST = join(PACKAGE_DIR, "dist", "index.js");
const inputsFile = join(CLI, BUNDLE_INPUTS);
if (!existsSync(inputsFile) || !existsSync(DIST))
  throw new Error("build dist/ first: pnpm --filter @defied/forge-cli build");
const inputs = JSON.parse(readFileSync(inputsFile, "utf8")) as string[];

type Manifest = { name: string; version: string };
const { bundledClosure, thirdPartyLicenses } = (await import(
  pathToFileURL(join(CLI, "..", "..", "scripts", "third-party-licenses.mjs")).href
)) as { bundledClosure: (cliDir: string) => Map<string, Manifest>; thirdPartyLicenses: (cliDir: string) => string };

/** name@version of every npm package with a file among the inputs (the package folder is the last node_modules/x). */
function bundledPackages(): string[] {
  const keys = inputs.flatMap((input) => {
    const at = input.lastIndexOf("node_modules/");
    if (at < 0) return [];
    const rest = input.slice(at + "node_modules/".length).split("/");
    const name = rest[0]?.startsWith("@") ? `${rest[0]}/${rest[1]}` : (rest[0] ?? "");
    const dir = resolve(CLI, input.slice(0, at + "node_modules/".length), name);
    const { version } = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as Manifest;
    return [`${name}@${version}`];
  });
  return [...new Set(keys)].sort();
}

const closureKeys = () =>
  [...new Set([...bundledClosure(CLI).values()].map(({ name, version }) => `${name}@${version}`))].sort();

describe("dist/index.js", () => {
  it("bundles exactly BUNDLED's installed closure (the engines check and THIRD_PARTY_LICENSES.md walk it)", () => {
    const bundled = bundledPackages();
    expect(bundled.length).toBeGreaterThan(30);
    // A runtime dependency added to a workspace package (templates, generator, stack-config...) lands here first:
    // add it to apps/cli/scripts/bundled.ts and as a devDependency of apps/cli.
    expect(bundled).toEqual(closureKeys());
  });

  // The embedded template sources (shadcn/ui, Prism) follow under their own top-level heading.
  it("THIRD_PARTY_LICENSES.md lists exactly the bundled packages", () => {
    const headings = (thirdPartyLicenses(CLI).split("\n# Embedded template sources\n")[0] ?? "")
      .split("\n")
      .filter((line) => line.startsWith("## "))
      .map((line) => line.slice(3))
      .sort();
    expect(headings).toEqual(bundledPackages());
  });

  it("ships React's production build and no devtools", () => {
    expect(inputs.filter((input) => /\.development\.js$/.test(input))).toEqual([]);
    expect(inputs.filter((input) => /node_modules\/(react-devtools-core|ws)\//.test(input))).toEqual([]);
    expect(inputs.filter((input) => /node_modules\/ink\/build\/devtools(-window-polyfill)?\.js$/.test(input))).toEqual(
      [],
    );
    expect(inputs.some((input) => /node_modules\/react\/cjs\/react\.production\.js$/.test(input))).toBe(true);
    expect(inputs.some((input) => /node_modules\/ink\/build\/reconciler\.js$/.test(input))).toBe(true);
  });

  it("loads nothing but Node built-ins", () => {
    const specifiers = distSpecifiers(DIST);
    expect(specifiers.length).toBeGreaterThan(10);
    expect([...new Set(specifiers.filter((specifier) => !isBuiltin(specifier)))]).toEqual([]);
  });

  describe("with DEV=true (Ink's devtools switch)", () => {
    const outside = mkdtempSync(join(tmpdir(), "forge-dev-"));
    afterAll(() => rmSync(outside, { recursive: true, force: true }));

    // A copy of dist/ outside any package: Ink's DEV path reads ../package.json next to the running file.
    it("prints its version and nothing on stderr, outside any package", () => {
      mkdirSync(join(outside, "dist"));
      copyFileSync(DIST, join(outside, "dist", "index.js"));
      expect(existsSync(join(outside, "package.json"))).toBe(false);
      expect(existsSync(join(dirname(outside), "package.json"))).toBe(false);
      const run = spawnSync(process.execPath, [join(outside, "dist", "index.js"), "--version"], {
        cwd: outside,
        encoding: "utf8",
        env: { ...process.env, DEV: "true", NO_COLOR: "1" },
      });
      expect(run.status, run.stderr).toBe(0);
      expect(run.stderr).toBe("");
      expect(run.stdout.trim()).toMatch(/^\d+\.\d+\.\d+/);
    });
  });
});
