/**
 * Publishes @defied/forge-cli to npm, from the release workflow (changesets/action's `publish` step).
 *
 *   node scripts/publish-cli.mjs          # build, stage, publish with provenance, tag (skips if the version exists)
 *   node scripts/publish-cli.mjs --pack   # build and stage only; prints the path of the .tgz npm would publish
 *
 * Staging copies dist/, README.md and LICENSE with a manifest stripped of devDependencies and scripts: the internal
 * @defied-forge/* packages are bundled into dist/, and listing them would show broken links on the npm page.
 */
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const cliDir = join(root, "apps", "cli");
const stageRoot = join(root, ".release");
const stage = join(stageRoot, "package");
const windows = process.platform === "win32";

function run(command, args, options = {}) {
  // pnpm/npm are .cmd shims on Windows: shell there, with constant arguments only.
  const result = spawnSync(command, args, { stdio: "inherit", shell: windows, ...options });
  if (result.status !== 0) throw new Error(`${command} ${args.join(" ")} failed (${result.status ?? result.signal})`);
}

function stagePackage() {
  const manifest = JSON.parse(readFileSync(join(cliDir, "package.json"), "utf8"));
  run("pnpm", ["--filter", manifest.name, "build"], { cwd: root });
  rmSync(stageRoot, { recursive: true, force: true });
  mkdirSync(stage, { recursive: true });
  for (const entry of [...manifest.files, "README.md", "LICENSE"])
    cpSync(join(cliDir, entry), join(stage, entry), { recursive: true });
  const { devDependencies: _dev, scripts: _scripts, ...rest } = manifest;
  const catalog = readCatalog();
  const dependencies = Object.fromEntries(
    Object.entries(rest.dependencies ?? {}).map(([name, range]) => {
      // npm publishes ranges verbatim: pnpm's catalog: protocol must become the catalog's real range.
      if (range === "catalog:") {
        if (!catalog[name]) throw new Error(`${name}@catalog: has no entry in pnpm-workspace.yaml's catalog`);
        return [name, catalog[name]];
      }
      if (String(range).startsWith("workspace:"))
        throw new Error(`${name}@${range}: bundle internal packages instead of depending on them`);
      return [name, range];
    }),
  );
  const published = { ...rest, dependencies };
  writeFileSync(join(stage, "package.json"), `${JSON.stringify(published, null, 2)}\n`);
  return published;
}

/** The default catalog of pnpm-workspace.yaml (`catalog:` followed by indented `name: range` lines). */
function readCatalog() {
  const lines = readFileSync(join(root, "pnpm-workspace.yaml"), "utf8").split(/\r?\n/);
  const start = lines.findIndex((line) => line.trim() === "catalog:");
  const entries = {};
  for (const line of start < 0 ? [] : lines.slice(start + 1)) {
    const match = /^\s+("?)([^":]+)\1:\s*(\S+)\s*$/.exec(line);
    if (!match) break;
    entries[match[2]] = match[3].replace(/^["']|["']$/g, "");
  }
  return entries;
}

function alreadyPublished(name, version) {
  const result = spawnSync("npm", ["view", `${name}@${version}`, "version"], { encoding: "utf8", shell: windows });
  return result.status === 0 && result.stdout.trim() === version;
}

const packOnly = process.argv.includes("--pack");
// The release workflow builds and stages in an unprivileged job, then publishes that staged folder here.
const fromStage = process.argv.includes("--from-stage");
const published = fromStage ? JSON.parse(readFileSync(join(stage, "package.json"), "utf8")) : stagePackage();
if (packOnly) {
  run("npm", ["pack", "--pack-destination", stageRoot], { cwd: stage, stdio: ["ignore", "ignore", "inherit"] });
  const tarball = readdirSync(stageRoot).find((file) => file.endsWith(".tgz"));
  if (!tarball) throw new Error("npm pack produced no tarball");
  console.log(join(stageRoot, tarball));
} else {
  if (alreadyPublished(published.name, published.version)) {
    console.log(`${published.name}@${published.version} is already on npm: nothing to publish.`);
  } else {
    // Provenance links the package to this workflow run; it needs the GitHub OIDC token (id-token: write).
    run("npm", ["publish", "--access", "public", "--provenance"], { cwd: stage });
  }
  // Also after a re-run that found the version already published: a run that published but failed before tagging
  // must still get its tag. `changeset tag` skips existing tags and prints the "New tag:" lines that
  // changesets/action turns into GitHub releases (printing our own as well would create each release twice).
  run("pnpm", ["changeset", "tag"], { cwd: root });
}
