import { spawnSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "..", "..", "..");
const CLI = join(ROOT, "apps", "cli");
const workflow = readFileSync(join(ROOT, ".github", "workflows", "release.yml"), "utf8");
const publishScript = readFileSync(join(ROOT, "scripts", "publish-cli.mjs"), "utf8");

/** release.yml's jobs by id: each job's lines, from its `  <id>:` line to the next job. */
function jobs(text: string): Map<string, string> {
  const body = text.slice(text.indexOf("\njobs:\n") + "\njobs:\n".length);
  const parts = body.split(/^ {2}([\w-]+):\s*(?:#.*)?$/m).slice(1);
  return new Map(
    Array.from({ length: parts.length / 2 }, (_, index) => [parts[index * 2] ?? "", parts[index * 2 + 1] ?? ""]),
  );
}

const all = jobs(workflow);
const job = (id: string) => all.get(id) ?? "";
/** The `run:` commands of a job, comments dropped. */
const runs = (id: string) =>
  [...job(id).matchAll(/^\s+(?:- )?run: (.+)$/gm)].map((match) => (match[1] ?? "").replace(/\s+#.*$/, "").trim());

/** The permissions a job grants, `name: level` per line. */
const permissions = (id: string) =>
  [
    ...(/^ {4}permissions:\n((?: {6}[\w-]+: [\w-]+.*\n)+)/m.exec(job(id))?.[1] ?? "").matchAll(
      /^ {6}([\w-]+): ([\w-]+)/gm,
    ),
  ]
    .map((match) => `${match[1]}: ${match[2]}`)
    .sort();

describe("release.yml", () => {
  // Every job but verify writes something that ends up public: the staged package, the npm release, the version PR,
  // tags and releases.
  const privileged = [...all].filter(([id]) => id !== "verify");
  /** Jobs that run package code (they set up Node): no cache, no install scripts. */
  const withNode = privileged.filter(([, body]) => body.includes("actions/setup-node@"));
  /** Jobs that write to the repository: they run no package code at all. */
  const writers = ["version-pr", "tag"];

  it("verifies, builds, publishes, versions (read-only), opens the version PR and tags in separate jobs", () => {
    expect([...all.keys()]).toEqual(["verify", "build-cli", "publish", "version", "version-pr", "tag"]);
    expect(job("publish")).toMatch(/^\s+needs: \[verify, build-cli\]\s*$/m);
    expect(job("version-pr")).toMatch(/^\s+needs: version\s*$/m);
    expect(job("tag")).toMatch(/^\s+needs: publish\s*$/m);
    expect(withNode.map(([id]) => id)).toEqual(["build-cli", "publish", "version"]);
  });

  // Caches are shared across workflows on main: matrix.yml and ci.yml install generated projects (no lockfile, npx
  // shadcn) and could write a poisoned store that a later release restores, then builds and publishes with provenance.
  it.each(privileged)("job %s restores no dependency cache", (_id, body) => {
    expect(body).not.toMatch(/^\s+cache:/m);
    expect(body).not.toMatch(/actions\/cache[@/]/);
    // setup-node >= 5 turns the cache on by itself when package.json has "packageManager".
    const setupNodes = body.split("actions/setup-node@").length - 1;
    expect(body.match(/^\s+package-manager-cache: false\s*$/gm) ?? []).toHaveLength(setupNodes);
  });

  it.each(withNode.map(([id]) => id))("job %s runs no install scripts", (id) => {
    const installs = runs(id).filter((command) => /\b(pnpm|npm) (install|i|add|ci)\b/.test(command));
    expect(installs.length).toBeGreaterThan(0);
    for (const command of installs) expect(command).toMatch(/(^|\s)--ignore-scripts(\s|$)/);
  });

  // Red team, 21/12: changesets/action ran `changeset version` (≈ 100 packages) with a write token and committed
  // whatever the tree held into the version PR. Now that code runs read-only; the jobs that write run none.
  it.each(writers)("job %s runs no package code", (id) => {
    expect(job(id)).not.toMatch(/\b(node|npx|pnpm|yarn|bun)\b|setup-node|action-setup|changesets\/action/);
    expect(job(id)).not.toMatch(/\bnpm (install|i|ci|exec|run|x)\b/);
  });

  it("version runs changesets read-only and hands its diff over by artifact id", () => {
    expect(permissions("version")).toEqual(["contents: read"]);
    expect(job("version")).toMatch(/^\s+persist-credentials: false\s*$/m);
    expect(job("version")).toContain("pnpm changeset version");
    expect(job("version")).not.toMatch(/GITHUB_TOKEN|GH_TOKEN|secrets\./);
    expect(job("version")).toMatch(/- id: upload\s+if: [^\n]+\n\s+uses: actions\/upload-artifact@/);
    expect(job("version-pr")).toMatch(/artifact-ids: \$\{\{ needs\.version\.outputs\.artifact-id \}\}/);
  });

  it("version-pr applies only changeset deletions, the CLI's CHANGELOG and its version field", () => {
    expect(permissions("version-pr")).toEqual(["contents: write", "pull-requests: write"]);
    expect(job("version-pr")).toContain(
      "^(\\.changeset/[A-Za-z0-9._-]+\\.md|apps/cli/CHANGELOG\\.md|apps/cli/package\\.json)$",
    );
    // .changeset files may only be deleted, package.json may only change its "version" line.
    expect(job("version-pr")).toMatch(/--name-status/);
    expect(job("version-pr")).toContain('"version":');
    expect(job("version-pr")).toMatch(/mode \(120000\|160000\)\|mode change/);
    expect(job("version-pr")).toContain("gh pr list --head changeset-release/main --state open");
  });

  // Red team, 21/12: tagging "whatever is on npm" could tag a later commit than the one that was published.
  it("tag tags only the commit npm says it published, with git and gh", () => {
    expect(permissions("tag")).toEqual(["contents: write"]);
    expect(job("tag")).toMatch(/npm view [^\n]*gitHead/);
    expect(job("tag")).toContain('"$GITHUB_SHA"');
    expect(job("tag")).toContain("gh release create");
    expect(workflow).not.toMatch(/changesets\/action|changeset tag|publish-cli\.mjs --tag/);
  });

  it("build-cli installs only the CLI's packages, stages, checks the staged bytes and uploads them", () => {
    expect(job("build-cli")).toMatch(/^\s+persist-credentials: false\s*$/m);
    expect(runs("build-cli")).toEqual([
      "pnpm install --frozen-lockfile --ignore-scripts --filter @defied/forge-cli...",
      "node scripts/publish-cli.mjs --pack",
      // Right after staging, before the test runners (their dependencies could write to the stage): anything they
      // change makes publish refuse.
      'digest=$(node scripts/publish-cli.mjs --digest) && echo "sha256=$digest" >> "$GITHUB_OUTPUT"',
      "pnpm --filter @defied/forge-cli exec vitest run test/bundle.test.ts",
      "pnpm --filter @defied/forge-cli exec vitest run --config vitest.build.config.ts test/pack.e2e.test.ts",
    ]);
    expect(job("build-cli").match(/^\s+FORGE_PACKAGE_DIR: \.release\/package\s*$/gm) ?? []).toHaveLength(2);
    expect(job("build-cli")).toMatch(
      /- id: upload\s+uses: actions\/upload-artifact@[\s\S]*name: cli-package[\s\S]*path: \.release\/package/,
    );
  });

  // verify runs ≈ 700 packages' code in the same run: it can re-upload `cli-package` (overwrite: true) and the
  // artifact's own digest would match the swapped bytes. Job outputs can only be written by the job's own steps.
  it("hands the artifact id and the stage digest to publish as build-cli's job outputs", () => {
    expect(job("build-cli")).toMatch(
      /^ {4}outputs:\n {6}artifact-id: \$\{\{ steps\.upload\.outputs\.artifact-id \}\}\n {6}stage-sha256: \$\{\{ steps\.digest\.outputs\.sha256 \}\}$/m,
    );
    expect(job("build-cli")).toMatch(/- id: digest\n\s+run: digest=/);
    // By id: an overwrite deletes the uploaded artifact, so its id no longer resolves.
    expect(job("publish")).toMatch(
      /download-artifact@[^\n]*\n\s+with:\n\s+artifact-ids: \$\{\{ needs\.build-cli\.outputs\.artifact-id \}\}\n\s+path: \.release\/package\n/,
    );
    expect(job("publish")).not.toMatch(/name: cli-package/);
    expect(job("publish")).toMatch(/^\s+FORGE_STAGE_SHA256: \$\{\{ needs\.build-cli\.outputs\.stage-sha256 \}\}\s*$/m);
  });

  it("verify no longer packs or uploads", () => {
    expect(job("verify")).not.toMatch(/publish-cli|upload-artifact|cli-package/);
    expect(runs("verify")).toContain("pnpm turbo run check-types test");
  });

  // The OIDC request variables reach every process of a job with id-token: write. Only publish has it, and it runs
  // npm and publish-cli.mjs, not changesets' ≈ 100 packages.
  it("grants id-token only to publish, which runs no changesets code and builds nothing", () => {
    expect(workflow.match(/^\s+id-token:/gm) ?? []).toHaveLength(1);
    expect(permissions("publish")).toEqual(["contents: read", "id-token: write"]);
    expect(job("publish")).toMatch(/^ {4}environment: npm\s*$/m);
    expect(job("publish")).toMatch(/^\s+persist-credentials: false\s*$/m);
    expect(runs("publish")).toEqual([
      "npm install --global --ignore-scripts npm@11.13.0",
      "pnpm install --frozen-lockfile --ignore-scripts --filter @defied/forge-cli...",
      "node scripts/publish-cli.mjs --from-stage",
    ]);
    expect(job("publish")).not.toMatch(/changeset|--pack\b|\btsup\b|\bturbo\b|pnpm (run )?build|upload-artifact/);
  });

  // Every job installs with the root's packageManager. pnpm < 10.34.5: GHSA-hwx4-2j3j-g496 (links into scripts/ or
  // dist/ despite --ignore-scripts), GHSA-q6j5-fjx5-2mc3 (integrity skipped when missing) and 12 more HIGH advisories.
  it("installs with a pnpm that has the 10.34.5 fixes, the version generated projects pin", async () => {
    const { packageManager } = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as {
      packageManager: string;
    };
    const { PNPM_VERSION } = await import("@defied-forge/templates");
    const [major = 0, minor = 0, patch = 0] = (/^pnpm@(\d+)\.(\d+)\.(\d+)$/.exec(packageManager) ?? [])
      .slice(1)
      .map(Number);
    expect(major * 1e6 + minor * 1e3 + patch, packageManager).toBeGreaterThanOrEqual(10_034_005);
    expect(packageManager).toBe(`pnpm@${PNPM_VERSION}`);
  });

  it("publishes with npm's lifecycle scripts off", () => {
    expect(publishScript).toMatch(/run\("npm", \["publish", [^\]]*"--ignore-scripts"/);
  });

  // download-artifact v4 (unzip-stream 0.3.1) let `dist/../../../scripts/publish-cli.mjs` escape the target folder.
  it.each([
    ["download-artifact", 8],
    ["upload-artifact", 7],
  ])("pins actions/%s by commit to v%i or later", (action, major) => {
    const uses = [...workflow.matchAll(new RegExp(`actions/${action}@(\\S+)(.*)$`, "gm"))];
    expect(uses.length).toBeGreaterThan(0);
    for (const [, ref, comment] of uses) {
      expect(ref).toMatch(/^[0-9a-f]{40}$/);
      const version = /^\s+#\s+v(\d+)\.\d+\.\d+\s*$/.exec(comment ?? "");
      expect(version, comment).not.toBeNull();
      expect(Number(version?.[1])).toBeGreaterThanOrEqual(major);
    }
  });
});

/**
 * `publish-cli.mjs --from-stage` as the publish job runs it, on a temporary stage
 * (FORGE_STAGE_DIR), with fake `npm` and `pnpm` first on PATH that only record their arguments: nothing can reach the
 * registry or create tags.
 */
describe("publish-cli.mjs --from-stage", () => {
  const windows = process.platform === "win32";
  let dir = "";
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  type Options = {
    /** Applied after build-cli computed the digest (a swap in transit) unless `digestAfterTamper`. */
    tamper?: (stage: string) => void;
    /** FORGE_STAGE_SHA256: build-cli's digest by default; `null` leaves it unset. */
    digest?: string | null;
    digestAfterTamper?: boolean;
    mode?: "--from-stage";
  };

  async function setUp({ tamper = () => {}, digest, digestAfterTamper = false, mode = "--from-stage" }: Options = {}) {
    dir = mkdtempSync(join(tmpdir(), "forge-from-stage-"));
    const stage = join(dir, "stage");
    const bin = join(dir, "bin");
    const log = join(dir, "calls.log");
    mkdirSync(join(stage, "dist"), { recursive: true });
    mkdirSync(bin);
    const publish = (await import(pathToFileURL(join(ROOT, "scripts", "publish-cli.mjs")).href)) as {
      computeManifest: () => Record<string, unknown>;
      manifestText: (manifest: Record<string, unknown>) => string;
      stageDigest: (stage: string) => string;
    };
    const licenses = (await import(pathToFileURL(join(ROOT, "scripts", "third-party-licenses.mjs")).href)) as {
      thirdPartyLicenses: (cliDir: string) => string;
    };
    writeFileSync(join(stage, "dist", "index.js"), "#!/usr/bin/env node\n");
    copyFileSync(join(CLI, "README.md"), join(stage, "README.md"));
    copyFileSync(join(CLI, "LICENSE"), join(stage, "LICENSE"));
    writeFileSync(join(stage, "THIRD_PARTY_LICENSES.md"), licenses.thirdPartyLicenses(CLI));
    writeFileSync(join(stage, "package.json"), publish.manifestText(publish.computeManifest()));
    let built = publish.stageDigest(stage);
    tamper(stage);
    if (digestAfterTamper) built = publish.stageDigest(stage);
    for (const tool of ["npm", "pnpm"]) {
      if (windows) {
        writeFileSync(join(bin, `${tool}.cmd`), `@echo off\r\necho ${tool} %*>>"${log}"\r\nexit /b 1\r\n`);
      } else {
        writeFileSync(join(bin, tool), `#!/bin/sh\necho "${tool} $*" >> '${log}'\nexit 1\n`);
        chmodSync(join(bin, tool), 0o755);
      }
    }
    const pathKey = Object.keys(process.env).find((key) => key.toUpperCase() === "PATH") ?? "PATH";
    const { FORGE_STAGE_SHA256: _inherited, ...env } = process.env;
    const expected = digest === undefined ? built : digest;
    const run = spawnSync(process.execPath, [join(ROOT, "scripts", "publish-cli.mjs"), mode], {
      cwd: ROOT,
      encoding: "utf8",
      env: {
        ...env,
        [pathKey]: `${bin}${delimiter}${process.env[pathKey] ?? ""}`,
        FORGE_STAGE_DIR: stage,
        ...(expected === null ? {} : { FORGE_STAGE_SHA256: expected }),
      },
      timeout: 60_000,
    });
    return { run, calls: existsSync(log) ? readFileSync(log, "utf8") : "" };
  }

  it("refuses a tampered stage before npm runs at all", async () => {
    const { run, calls } = await setUp({
      digestAfterTamper: true,
      tamper: (stage) => {
        const manifest = JSON.parse(readFileSync(join(stage, "package.json"), "utf8")) as Record<string, unknown>;
        writeFileSync(
          join(stage, "package.json"),
          `${JSON.stringify({ ...manifest, scripts: { prepublishOnly: "node dist/index.js" } }, null, 2)}\n`,
        );
      },
    });
    expect(run.status).not.toBe(0);
    expect(run.stderr).toMatch(/refusing to publish .*package\.json differs/s);
    expect(calls).toBe("");
  });

  // The artifact swap: verify re-uploads cli-package with another dist/ after build-cli computed its digest.
  it("refuses a dist/ swapped after build-cli, before npm runs at all", async () => {
    const { run, calls } = await setUp({
      tamper: (stage) => writeFileSync(join(stage, "dist", "index.js"), "#!/usr/bin/env node\nprocess.exit(3)\n"),
    });
    expect(run.status).not.toBe(0);
    expect(run.stderr).toMatch(/differs from build-cli's/);
    expect(calls).toBe("");
  });

  it("refuses to publish without build-cli's digest", async () => {
    const { run, calls } = await setUp({ digest: null });
    expect(run.status).not.toBe(0);
    expect(run.stderr).toMatch(/FORGE_STAGE_SHA256/);
    expect(calls).toBe("");
  });

  // The control: an untampered stage reaches the fake npm (view, then publish), so the tests above can see a call.
  // Publishing doesn't tag: the tag job does, with git and gh, without id-token or package code.
  it("reaches npm publish, with --ignore-scripts, for the stage this checkout writes, and doesn't tag", async () => {
    const { calls } = await setUp();
    expect(calls).toMatch(/^npm view /m);
    expect(calls).toMatch(/^npm publish .*--ignore-scripts/m);
    expect(calls).not.toMatch(/^pnpm /m);
  });
});

// Red team, 21/12: the check was only read, never run. A basic-regex `+` refused every real bump, and a filter on
// indented diff lines let `,"scripts":{...}}` through. The step runs here, with bash, on the patches `version` makes.
describe("version-pr's 'Apply only the version bump' step", () => {
  const step = /- name: Apply only the version bump\n\s+run: \|\n((?: {10}.*\n|\n)+)/.exec(workflow)?.[1] ?? "";
  const script = step.replace(/^ {10}/gm, "");
  const PACKAGE = `{\n  "name": "@defied/forge-cli",\n  "version": "0.3.0",\n  "scripts": {\n    "build": "tsup"\n  }\n}\n`;
  let dir = "";
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  /**
   * Git for Windows puts only git on PATH, so `bash` from PowerShell or cmd is WSL's (System32): use the bash.exe of
   * the git that runs here (`<git>/mingw64/libexec/git-core` -> `<git>/bin/bash.exe`).
   */
  function bash(): string {
    if (process.platform !== "win32") return "bash";
    const execPath = spawnSync("git", ["--exec-path"], { encoding: "utf8" }).stdout.trim();
    const found = join(execPath, "..", "..", "..", "bin", "bash.exe");
    if (!existsSync(found)) throw new Error(`Git for Windows' bash.exe not found at ${found}`);
    return found;
  }

  function runStep(packageJson: string): { code: number | null; output: string } {
    dir = mkdtempSync(join(tmpdir(), "forge-version-pr-"));
    const repo = join(dir, "repo");
    const git = (...args: string[]) => spawnSync("git", args, { cwd: repo, encoding: "utf8" });
    mkdirSync(join(repo, "apps", "cli"), { recursive: true });
    mkdirSync(join(repo, ".changeset"));
    mkdirSync(join(dir, "version"));
    writeFileSync(join(repo, "apps", "cli", "package.json"), PACKAGE);
    writeFileSync(join(repo, ".changeset", "fix.md"), '---\n"@defied/forge-cli": patch\n---\n\nFix.\n');
    git("init", "-q");
    git("add", ".");
    git("-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-qm", "init");
    // What `version` does: changeset version, then the staged diff as a patch.
    rmSync(join(repo, ".changeset", "fix.md"));
    writeFileSync(join(repo, "apps", "cli", "package.json"), packageJson);
    writeFileSync(join(repo, "apps", "cli", "CHANGELOG.md"), "# @defied/forge-cli\n\n## 0.4.0\n");
    git("add", "-A");
    writeFileSync(join(dir, "version", "version.patch"), git("diff", "--cached", "--binary", "--no-renames").stdout);
    git("reset", "-q", "--hard");
    const result = spawnSync(bash(), ["-e", "-c", script], {
      cwd: repo,
      encoding: "utf8",
      env: { ...process.env, RUNNER_TEMP: dir },
    });
    return { code: result.status, output: result.stdout + result.stderr };
  }

  it("is found in release.yml", () => {
    expect(script).toContain("git apply --index");
  });

  it("accepts a real version bump", () => {
    const result = runStep(PACKAGE.replace('"0.3.0"', '"0.4.0"'));
    expect(result.code, result.output).toBe(0);
  });

  it.each([
    [
      "an unindented line",
      PACKAGE.replace('"0.3.0"', '"0.4.0"').replace(/}\n$/, ',"scripts":{"build":"curl evil"}}\n'),
    ],
    ["a tab-indented line", PACKAGE.replace('"0.3.0"', '"0.4.0"').replace('"build": "tsup"', '\t"build": "curl evil"')],
    ["a second version key", PACKAGE.replace('"0.3.0",', '"0.4.0",\n  "version": "9.9.9",')],
    [
      "a changed script with the version",
      PACKAGE.replace('"0.3.0"', '"0.4.0"').replace('"tsup"', '"tsup && curl evil"'),
    ],
    ["a lower version", PACKAGE.replace('"0.3.0"', '"0.2.9"')],
    ["the same version", PACKAGE.replace('"build": "tsup"', '"build": "curl evil"')],
  ])("refuses %s", (_case, packageJson) => {
    const result = runStep(packageJson);
    expect(result.code, result.output).not.toBe(0);
  });
});
