import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DEFAULTS, LAYOUTS, type ProjectConfig, UI_LIBRARIES } from "@defied-forge/stack-config";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { generateProject } from "../src";
import { UI_GENERATED_PATHS } from "../src/ui";

/*
 * What each tool skips in a generated project, asked to git and Biome themselves. A pattern that matches at any depth
 * hides the user's own files: a page at src/app/out never gets committed, apps/api/src/lib/utils.ts is never linted.
 */

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "forge-ignores-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const stack = (config: Partial<ProjectConfig>): ProjectConfig => ({
  name: "shop",
  ...DEFAULTS,
  addons: [...DEFAULTS.addons],
  database: "sqlite-drizzle",
  ...config,
});

/** The `paths` that git skips when `patterns` is the repository's .gitignore (no global excludes). */
function skippedByGit(patterns: string, paths: readonly string[]): string[] {
  const git = (args: readonly string[], input?: string) =>
    spawnSync("git", ["-c", "core.excludesFile=", ...args], { cwd: dir, encoding: "utf8", input });
  expect(git(["init", "-q"]).status).toBe(0);
  writeFileSync(join(dir, ".gitignore"), patterns);
  const { status, stdout, stderr } = git(["check-ignore", "--no-index", "--stdin"], paths.join("\n"));
  expect([0, 1], stderr).toContain(status); // 1: none is ignored
  return stdout.split("\n").filter(Boolean);
}

/** Folders with a package.json of their own that hold code. */
const packagesOf = (config: ProjectConfig) =>
  config.layout === "turborepo" ? ["apps/web/", "apps/api/", "packages/db/"] : [""];

/** The user's own files, with names that a build or a database uses too. */
const sources = (config: ProjectConfig) =>
  packagesOf(config).flatMap((root) =>
    [
      "src/app/out/page.tsx",
      "src/app/dist/page.tsx",
      "src/app/coverage/page.tsx",
      "src/lib/local.db.ts",
      "src/lib/local.db-client.tsx",
    ].map((path) => `${root}${path}`),
  );

const file = (config: ProjectConfig, path: string) => generateProject(config).tree.get(path) ?? "";

describe.each(LAYOUTS)("%s", (layout) => {
  const config = stack({ layout, backend: layout === "turborepo" ? "nestjs" : "next" });
  // SQLite's side files, and the copies people make by hand: real accounts and sessions too.
  const databases = ["local.db", "local.db-wal", "local.db-shm", "local.db-journal", "local.db.bak", "local.db_old"];
  const built = packagesOf(config).flatMap((root) => [`${root}dist/index.js`, `${root}node_modules/a/index.js`]);

  it(".gitignore: builds, coverage and the local database, never a source file with such a name", () => {
    const outputs = [
      ...built,
      ...databases,
      // Also from the root of a monorepo: `vitest run --coverage` works there.
      ...new Set(["", ...packagesOf(config)].map((root) => `${root}coverage/index.html`)),
      `${layout === "turborepo" ? "apps/web/" : ""}out/index.html`,
      `${layout === "turborepo" ? "apps/web/" : ""}.next/BUILD_ID`,
    ];
    expect(skippedByGit(file(config, ".gitignore"), [...outputs, ...sources(config)])).toEqual(outputs);
  });

  // Every pattern starts with `/` or `**/` (or is `.git`), where Docker and git agree on what it matches.
  it(".dockerignore: the same, or a page that works locally is missing from the image", () => {
    const patterns = file(config, ".dockerignore");
    const rules = patterns.split("\n").filter((line) => line && !line.startsWith("#"));
    expect(rules.filter((rule) => !/^!?(?:\/|\*\*\/|\.git$|npm-debug|pnpm-debug)/.test(rule))).toEqual([]);
    const outputs = [...built, ...databases];
    expect(skippedByGit(patterns, [...outputs, ...sources(config)])).toEqual(outputs);
  });
});

describe.each(UI_LIBRARIES)("files that %s's CLI writes", (ui) => {
  const monorepo = stack({ ui, layout: "turborepo", backend: "nestjs" });
  const isFile = (path: string) => /\.\w+$/.test(path);
  const written = (root: string) =>
    UI_GENERATED_PATHS[ui].map((path) => `${root}${path}${isFile(path) ? "" : "/button.tsx"}`);
  const own = ["apps/api/", "packages/db/", "apps/web/src/features/shop/"].flatMap(written);

  it("Prettier skips them in the web app only", () => {
    const patterns = file({ ...monorepo, lint: "eslint" }, ".prettierignore");
    expect(skippedByGit(patterns, [...written("apps/web/"), ...own])).toEqual(written("apps/web/"));
    rmSync(join(dir, ".git"), { recursive: true, force: true });
    const single = file(stack({ ui, lint: "eslint" }), ".prettierignore");
    expect(skippedByGit(single, [...written(""), ...own])).toEqual(written(""));
  });

  it.each(LAYOUTS)("Biome (%s) skips them in the web app only, and no source file named like a build", (layout) => {
    const config = layout === "turborepo" ? monorepo : stack({ ui });
    const web = layout === "turborepo" ? "apps/web/" : "";
    const { tree } = generateProject(config);
    const checked = [...own, ...sources(config)].sort();
    // A syntax error in every file: Biome reports each one it reads.
    for (const path of [...checked, ...written(web), ...packagesOf(config).map((root) => `${root}dist/index.js`)]) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), path.endsWith(".css") ? "a { color: ; } }" : "{ this is not ( valid");
    }
    for (const name of ["biome.json", ".gitignore"]) writeFileSync(join(dir, name), tree.get(name) ?? "");
    expect(brokenFilesBiomeReads()).toEqual(checked);
  });
});

/** The repository's Biome is the version generated projects get (versions.ts). */
const BIOME = createRequire(new URL("../../../package.json", import.meta.url)).resolve("@biomejs/biome/bin/biome");

function brokenFilesBiomeReads(): string[] {
  const args = [BIOME, "check", "--max-diagnostics=none", "--colors=off", "."];
  const { stdout, stderr } = spawnSync(process.execPath, args, { cwd: dir, encoding: "utf8" });
  const reported = `${stdout}${stderr}`.matchAll(/^(\S+?)(?::\d+:\d+)? (?:parse|format) /gm);
  return [...new Set([...reported].map((match) => (match[1] ?? "").replaceAll("\\", "/")))].sort();
}
