import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { isBuiltin } from "node:module";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { distSpecifiers } from "./dist-imports";

/**
 * What `npx @defied/forge-cli` gets: the exact tarball the release workflow publishes (scripts/publish-cli.mjs --pack),
 * installed with npm into an empty folder, then run. Every runtime package is bundled into dist/, so the install
 * fetches nothing else (offline-safe, same for every package manager).
 *   pnpm --filter @defied/forge-cli test:build
 * FORGE_PACKAGE_DIR=.release/package packs that staged folder as it is (`npm pack --ignore-scripts`, what
 * `npm publish` sends) instead of building and staging again: release.yml's build-cli job checks the published bytes.
 */

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const MANIFEST = JSON.parse(readFileSync(join(ROOT, "apps/cli/package.json"), "utf8")) as {
  name: string;
  version: string;
};
const windows = process.platform === "win32";
const INSTALLED = "node_modules/@defied/forge-cli";
let tarball = "";
let consumer = "";
let npxDir = "";

let packDir = "";

/** The tarball to install: the staged FORGE_PACKAGE_DIR packed as is, or a fresh build staged by publish-cli.mjs. */
function packTarball(): string {
  const staged = process.env.FORGE_PACKAGE_DIR;
  if (staged) {
    packDir = mkdtempSync(join(tmpdir(), "forge-pack-"));
    const packed = spawnSync("npm", ["pack", "--ignore-scripts", "--pack-destination", packDir], {
      cwd: resolve(ROOT, staged),
      encoding: "utf8",
      shell: windows,
    });
    if (packed.status !== 0) throw new Error(`npm pack of ${staged} failed:\n${packed.stderr}`);
    const file = readdirSync(packDir).find((name) => name.endsWith(".tgz"));
    if (!file) throw new Error(`npm pack of ${staged} produced no tarball`);
    return join(packDir, file);
  }
  const packed = spawnSync(process.execPath, [join(ROOT, "scripts/publish-cli.mjs"), "--pack"], {
    cwd: ROOT,
    encoding: "utf8",
  });
  if (packed.status !== 0) throw new Error(`pack failed:\n${packed.stdout}\n${packed.stderr}`);
  return packed.stdout.trim().split(/\r?\n/).at(-1) ?? "";
}

beforeAll(() => {
  tarball = packTarball();
  consumer = mkdtempSync(join(tmpdir(), "forge-consumer-"));
  npxDir = mkdtempSync(join(tmpdir(), "forge-npx-"));
  writeFileSync(join(consumer, "package.json"), JSON.stringify({ name: "consumer", private: true }));
  const installed = spawnSync("npm", ["install", tarball, "--ignore-scripts", "--no-audit", "--no-fund"], {
    cwd: consumer,
    encoding: "utf8",
    shell: windows,
    timeout: 5 * 60_000,
  });
  if (installed.status !== 0) throw new Error(`npm install of the tarball failed:\n${installed.stderr}`);
}, 8 * 60_000);

afterAll(() => {
  for (const dir of [consumer, npxDir, packDir]) if (dir) rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

const forge = (...args: string[]) =>
  spawnSync(process.execPath, [join(consumer, INSTALLED, "dist/index.js"), ...args], {
    cwd: consumer,
    encoding: "utf8",
    env: { ...process.env, NO_COLOR: "1" },
    stdio: ["ignore", "pipe", "pipe"],
  });

/** Packages installed in the consumer (scoped ones as @scope/name), wherever npm put them. */
function installedPackages(modules = join(consumer, "node_modules")): string[] {
  if (!existsSync(modules)) return [];
  return readdirSync(modules)
    .filter((entry) => !entry.startsWith("."))
    .flatMap((entry) =>
      entry.startsWith("@") ? readdirSync(join(modules, entry)).map((scoped) => `${entry}/${scoped}`) : [entry],
    )
    .flatMap((name) => [name, ...installedPackages(join(modules, name, "node_modules"))]);
}

describe("the published package", () => {
  it("contains only dist, README, LICENSE and a manifest without dependencies or internal packages", () => {
    // A relative name: GNU tar (Git for Windows) reads "C:..." as a remote host.
    const listed = spawnSync("tar", ["-tzf", basename(tarball)], { cwd: dirname(tarball), encoding: "utf8" })
      .stdout.split(/\r?\n/)
      .filter(Boolean)
      .sort();
    expect(listed).toEqual([
      "package/LICENSE",
      "package/README.md",
      "package/THIRD_PARTY_LICENSES.md",
      "package/dist/index.js",
      "package/package.json",
    ]);
    const manifest = JSON.parse(readFileSync(join(consumer, INSTALLED, "package.json"), "utf8")) as Record<
      string,
      unknown
    >;
    for (const field of [
      "dependencies",
      "optionalDependencies",
      "peerDependencies",
      "bundleDependencies",
      "devDependencies",
      "scripts",
    ])
      expect(manifest[field], field).toBeUndefined();
    expect(JSON.stringify(manifest)).not.toMatch(/workspace:|catalog:|@defied-forge\//);
  });

  it("ships the licences of the packages it bundles", () => {
    const text = readFileSync(join(consumer, INSTALLED, "THIRD_PARTY_LICENSES.md"), "utf8");
    for (const name of ["ink", "react", "zod", "commander"])
      expect(text, name).toMatch(new RegExp(`^## ${name}@\\d`, "m"));
  });

  it("installs no other package", () => {
    expect(installedPackages()).toEqual(["@defied/forge-cli"]);
  });

  it("bundles its runtime packages: dist/ loads nothing but Node built-ins", () => {
    const dist = join(consumer, INSTALLED, "dist");
    const files = readdirSync(dist, { recursive: true, encoding: "utf8" }).filter((file) => /\.[cm]?js$/.test(file));
    expect(files).toEqual(["index.js"]);
    // Static imports, export-from, import(), require() and esbuild's __require(), from the syntax tree.
    const specifiers = distSpecifiers(join(dist, "index.js"));
    expect(specifiers.length).toBeGreaterThan(10);
    expect([...new Set(specifiers.filter((specifier) => !isBuiltin(specifier)))]).toEqual([]);
  });

  it("installs its `forge` bin and prints its version", () => {
    expect(existsSync(join(consumer, "node_modules/.bin", windows ? "forge.cmd" : "forge"))).toBe(true);
    expect(forge("--version").stdout.trim()).toBe(MANIFEST.version);
  });

  it("runs from npx with nothing else installed", () => {
    // `npx <tgz> --version` prints nothing with npm 11: name the package and its bin explicitly.
    const run = spawnSync("npx", ["--yes", "--package", tarball, "--", "forge", "--version"], {
      cwd: npxDir,
      encoding: "utf8",
      shell: windows,
      timeout: 2 * 60_000,
      env: { ...process.env, NO_COLOR: "1" },
    });
    expect(run.status, run.stderr).toBe(0);
    expect(run.stdout.trim().split(/\r?\n/).at(-1)).toBe(MANIFEST.version);
  });

  it("generates the default stack from the installed package alone", () => {
    const run = forge("create", "shop", "--yes", "--no-git");
    expect(run.status, run.stderr).toBe(0);
    for (const file of ["package.json", "forge.json", "src/app/page.tsx", "src/lib/auth.ts", "Dockerfile", ".env"]) {
      expect(existsSync(join(consumer, "shop", file)), file).toBe(true);
    }
    expect(JSON.parse(readFileSync(join(consumer, "shop", "forge.json"), "utf8")).generator).toBe(
      `${MANIFEST.name}@${MANIFEST.version}`,
    );
  });
});
