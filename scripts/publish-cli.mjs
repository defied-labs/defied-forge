/**
 * Publishes @defied/forge-cli to npm, from the release workflow (changesets/action's `publish` step).
 *
 *   node scripts/publish-cli.mjs              # build, stage, publish with provenance (skips if the version exists)
 *   node scripts/publish-cli.mjs --pack       # build and stage only; prints the path of the .tgz npm would publish
 *   node scripts/publish-cli.mjs --digest     # print the SHA-256 of the staged folder (build-cli's job output)
 *   node scripts/publish-cli.mjs --from-stage # publish .release/package (staged by --pack in another job); needs
 *                                             # FORGE_STAGE_SHA256 = what --digest printed there.
 *
 * Tags and GitHub releases come from release.yml's `tag` job (git and gh, for the commit npm says it published).
 *
 * Staging copies dist/, README.md and LICENSE with a manifest stripped of devDependencies and scripts. Every runtime
 * package is bundled into dist/ (apps/cli/tsup.config.ts), so the published manifest has no dependencies at all:
 * every package manager runs exactly the versions the tests ran. THIRD_PARTY_LICENSES.md lists the bundled packages
 * with their licence texts (scripts/third-party-licenses.mjs).
 *
 * --from-stage trusts nothing in the staged folder but dist/: the manifest, file list, README, LICENSE and
 * THIRD_PARTY_LICENSES.md must equal
 * what this checkout stages, and npm runs no lifecycle scripts while publishing. dist/ can't be compared (it is built in
 * the other job): it must hash to the digest build-cli handed over as a job output, which no other job can rewrite.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { THIRD_PARTY_LICENSES, thirdPartyLicenses } from "./third-party-licenses.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const windows = process.platform === "win32";
/** Manifest fields that make npm install other packages: the published CLI has none (it bundles them). */
const DEPENDENCY_FIELDS = [
  "dependencies",
  "optionalDependencies",
  "peerDependencies",
  "bundleDependencies",
  "bundledDependencies",
];

function run(command, args, options = {}) {
  // pnpm/npm are .cmd shims on Windows: shell there, with constant arguments only.
  const result = spawnSync(command, args, { stdio: "inherit", shell: windows, ...options });
  if (result.status !== 0) throw new Error(`${command} ${args.join(" ")} failed (${result.status ?? result.signal})`);
}

const readJson = (file) => JSON.parse(readFileSync(file, "utf8"));
const cliDirOf = (root) => join(root, "apps", "cli");

/** The dependency fields a manifest sets (an empty object or list counts: npm would still read it). */
const dependencyFieldsOf = (manifest) => DEPENDENCY_FIELDS.filter((field) => manifest?.[field] !== undefined);

/** The manifest npm publishes, computed from the checkout alone (no build, no staged files). */
export function computeManifest(root = ROOT) {
  const manifest = readJson(join(cliDirOf(root), "package.json"));
  const fields = dependencyFieldsOf(manifest);
  if (fields.length > 0)
    throw new Error(
      `apps/cli/package.json has ${fields.join(", ")}: bundle runtime packages (apps/cli/scripts/bundled.ts) instead`,
    );
  const { devDependencies: _dev, scripts: _scripts, ...published } = manifest;
  // Written at staging; npm ships it only when `files` lists it.
  const files = published.files.includes(THIRD_PARTY_LICENSES)
    ? published.files
    : [...published.files, THIRD_PARTY_LICENSES];
  return { ...published, files };
}

/** The exact package.json bytes staging writes (duplicate keys or other formatting can't hide in an equal parse). */
export const manifestText = (manifest) => `${JSON.stringify(manifest, null, 2)}\n`;

/** Staged names in messages: quoted and escaped, so a name with a newline can't print a workflow command. */
const quoted = (names) => names.map((name) => JSON.stringify(name)).join(", ");

/** The top-level entries of the staged folder: the manifest's `files` plus what npm always ships. */
export function expectedStageEntries(manifest) {
  return [...new Set([...manifest.files, "README.md", "LICENSE", "package.json"])].sort();
}

/**
 * Refuses a staged folder that isn't what this checkout would stage: other top-level entries, a different manifest
 * (scripts, dependencies, bin, anything), README, LICENSE or THIRD_PARTY_LICENSES.md. Only dist/ is taken as built.
 */
export function verifyStage(stage, { root = ROOT, manifest = computeManifest(root) } = {}) {
  const problems = [];
  const expectedEntries = expectedStageEntries(manifest);
  const entries = existsSync(stage) ? readdirSync(stage).sort() : [];
  const extra = entries.filter((entry) => !expectedEntries.includes(entry));
  const missing = expectedEntries.filter((entry) => !entries.includes(entry));
  if (extra.length > 0) problems.push(`unexpected entries: ${quoted(extra)}`);
  if (missing.length > 0) problems.push(`missing entries: ${quoted(missing)}`);
  const parse = (file) => {
    try {
      return readJson(join(stage, file));
    } catch (error) {
      problems.push(`${file} is not readable JSON (${JSON.stringify(error.message)})`);
      return undefined;
    }
  };
  if (entries.includes("package.json")) {
    const staged = parse("package.json");
    const fields = dependencyFieldsOf(staged);
    if (fields.length > 0) problems.push(`package.json declares ${fields.join(", ")}: the CLI ships with none`);
    if (staged !== undefined && !isDeepStrictEqual(staged, manifest)) {
      const keys = [...new Set([...Object.keys(staged ?? {}), ...Object.keys(manifest)])];
      const differing = keys.filter((key) => !isDeepStrictEqual(staged?.[key], manifest[key])).sort();
      problems.push(`package.json differs from the checkout's manifest (${quoted(differing) || "type"})`);
    } else if (
      staged !== undefined &&
      !readFileSync(join(stage, "package.json")).equals(Buffer.from(manifestText(manifest)))
    ) {
      // Same parse, other bytes: duplicate keys (JSON.parse keeps the last; bun links every `bin`), other formatting.
      problems.push("package.json differs from the checkout's manifest byte for byte (duplicate keys or formatting)");
    }
  }
  for (const file of ["README.md", "LICENSE"]) {
    if (!entries.includes(file)) continue;
    if (!readFileSync(join(stage, file)).equals(readFileSync(join(cliDirOf(root), file))))
      problems.push(`${file} differs from the checkout's`);
  }
  if (
    entries.includes(THIRD_PARTY_LICENSES) &&
    !readFileSync(join(stage, THIRD_PARTY_LICENSES)).equals(Buffer.from(thirdPartyLicenses(cliDirOf(root))))
  )
    problems.push(`${THIRD_PARTY_LICENSES} differs from the one computed from the checkout's install`);
  if (problems.length > 0)
    throw new Error(
      `refusing to publish ${JSON.stringify(stage)}: it is not what this checkout stages.\n  - ${problems.join("\n  - ")}`,
    );
}

/** The staged regular files, as sorted `/`-separated paths; anything else (a link, a device) is refused. */
function stageFiles(stage, dir = "") {
  return readdirSync(join(stage, dir))
    .sort()
    .flatMap((entry) => {
      const path = dir ? `${dir}/${entry}` : entry;
      const stats = lstatSync(join(stage, path));
      if (stats.isDirectory()) return stageFiles(stage, path);
      if (!stats.isFile()) throw new Error(`refusing to hash ${JSON.stringify(path)}: not a regular file`);
      return [path];
    });
}

/**
 * SHA-256 of the staged folder: every file's path, length and bytes, in path order (lengths keep file boundaries, so
 * bytes moved from one file to the next change it). Empty folders don't count: npm doesn't ship them.
 */
export function stageDigest(stage) {
  const hash = createHash("sha256");
  for (const path of stageFiles(stage)) {
    const bytes = readFileSync(join(stage, path));
    hash.update(`${JSON.stringify(path)} ${bytes.length}\n`);
    hash.update(bytes);
  }
  return hash.digest("hex");
}

/** Refuses a stage that doesn't hash to `expected`, the digest build-cli computed before uploading it. */
export function verifyStageDigest(stage, expected) {
  if (typeof expected !== "string" || !/^[0-9a-f]{64}$/.test(expected))
    throw new Error("FORGE_STAGE_SHA256 must be build-cli's stage digest (64 lowercase hex characters)");
  const actual = stageDigest(stage);
  if (actual !== expected)
    throw new Error(`refusing to publish: the stage's digest ${actual} differs from build-cli's ${expected}`);
}

function stagePackage(root, stageRoot, stage) {
  const cliDir = cliDirOf(root);
  const manifest = computeManifest(root);
  run("pnpm", ["--filter", manifest.name, "build"], { cwd: root });
  // Empty .release/ rather than delete it: on Windows a folder that is some process's working directory can't be removed.
  for (const entry of existsSync(stageRoot) ? readdirSync(stageRoot) : [])
    rmSync(join(stageRoot, entry), { recursive: true, force: true });
  mkdirSync(stage, { recursive: true });
  for (const entry of [...manifest.files.filter((file) => file !== THIRD_PARTY_LICENSES), "README.md", "LICENSE"])
    cpSync(join(cliDir, entry), join(stage, entry), { recursive: true });
  writeFileSync(join(stage, THIRD_PARTY_LICENSES), thirdPartyLicenses(cliDir));
  writeFileSync(join(stage, "package.json"), manifestText(manifest));
  verifyStage(stage, { root, manifest });
  return manifest;
}

/** npm's JSON answer to `args`, run in `cwd` (always explicit: Windows looks for commands in the current folder first). */
function npmJson(args, cwd) {
  const result = spawnSync("npm", [...args, "--json"], { cwd, encoding: "utf8", shell: windows });
  if (result.status !== 0 || result.stdout.trim() === "") return undefined;
  try {
    return JSON.parse(result.stdout);
  } catch {
    throw new Error(`npm ${args[0]} didn't answer with JSON`);
  }
}

/**
 * Whether this version is on npm already: after every ordinary merge (published from an earlier commit; the tag job
 * checks who signed it), and on a re-run, where npm must hold the very package this commit builds.
 */
function alreadyPublished({ name, version }, dir) {
  const onNpm = npmJson(["view", `${name}@${version}`], ROOT);
  if (onNpm === undefined) return false;
  const { gitHead, dist } = onNpm;
  if (typeof gitHead !== "string" || !/^[0-9a-f]{40}$/.test(gitHead))
    throw new Error(`${name}@${version} is on npm without the commit it was published from: release.yml didn't do it`);
  const { GITHUB_SHA: commit } = process.env;
  if (gitHead === commit) {
    const integrity = npmJson(["pack", "--dry-run", "--ignore-scripts"], dir)?.[0]?.integrity;
    if (!integrity || dist?.integrity !== integrity)
      throw new Error(`${name}@${version} on npm isn't the package this commit builds (another integrity)`);
  }
  console.log(`${name}@${version} is already on npm, from commit ${gitHead}: nothing to publish.`);
  return true;
}

/** Packs the staged folder and prints the path of the .tgz npm would publish. */
function pack(stageRoot, stage) {
  run("npm", ["pack", "--ignore-scripts", "--pack-destination", stageRoot], {
    cwd: stage,
    stdio: ["ignore", "ignore", "inherit"],
  });
  const tarball = readdirSync(stageRoot).find((file) => file.endsWith(".tgz"));
  if (!tarball) throw new Error("npm pack produced no tarball");
  console.log(join(stageRoot, tarball));
}

/** Publishes `dir` with provenance, unless the version is already on npm. */
function publish(manifest, dir) {
  if (alreadyPublished(manifest, dir)) return;
  // Provenance links the package to this workflow run; it needs the GitHub OIDC token (id-token: write).
  // --ignore-scripts: npm would otherwise run prepublishOnly/prepack/prepare/publish from the staged manifest here,
  // in the job that holds the OIDC token.
  run("npm", ["publish", "--access", "public", "--provenance", "--ignore-scripts"], { cwd: dir });
}

function main(argv) {
  const stageRoot = join(ROOT, ".release");
  const stage = join(stageRoot, "package");
  // Where the staged package is (tests point it at a temporary copy); --pack always stages into .release/package.
  const { FORGE_STAGE_DIR: stageDir, FORGE_STAGE_SHA256: expectedDigest } = process.env;
  const stagedDir = stageDir ? resolve(stageDir) : stage;
  if (argv.includes("--digest")) {
    console.log(stageDigest(stagedDir));
  } else if (argv.includes("--from-stage")) {
    // The publish job publishes the folder build-cli staged: exactly what this checkout stages (dist/ aside), with
    // the bytes build-cli hashed, whatever the artifact says.
    const manifest = computeManifest(ROOT);
    verifyStage(stagedDir, { root: ROOT, manifest });
    verifyStageDigest(stagedDir, expectedDigest);
    publish(manifest, stagedDir);
  } else if (argv.includes("--pack")) {
    stagePackage(ROOT, stageRoot, stage);
    pack(stageRoot, stage);
  } else {
    publish(stagePackage(ROOT, stageRoot, stage), stage);
  }
}

const invokedDirectly =
  process.argv[1] !== undefined &&
  existsSync(process.argv[1]) &&
  realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
if (invokedDirectly) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    // GitHub's runner runs `##[name]` anywhere in a line as a command: a staged file could be named that way.
    console.error(`publish-cli: ${error instanceof Error ? error.message : String(error)}`.replaceAll("##[", "#_["));
    process.exit(1);
  }
}
