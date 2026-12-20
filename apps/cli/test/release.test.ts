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

describe("release.yml", () => {
  // The jobs whose files end up on npm: the one that builds and stages the package, and the one that publishes it.
  const shipping = [...all].filter(([, body]) => /cli-package|publish-cli\.mjs/.test(body));

  it("builds in build-cli and publishes in release, after verify and build-cli", () => {
    expect([...all.keys()]).toEqual(["verify", "build-cli", "release"]);
    expect(shipping.map(([id]) => id)).toEqual(["build-cli", "release"]);
    expect(job("release")).toMatch(/^\s+needs: \[verify, build-cli\]\s*$/m);
  });

  // Caches are shared across workflows on main: matrix.yml and ci.yml install generated projects (no lockfile, npx
  // shadcn) and could write a poisoned store that a later release restores, then builds and publishes with provenance.
  it.each(shipping)("job %s restores no dependency cache", (_id, body) => {
    expect(body).not.toMatch(/^\s+cache:/m);
    expect(body).not.toMatch(/actions\/cache[@/]/);
    // setup-node >= 5 turns the cache on by itself when package.json has "packageManager".
    const setupNodes = body.split("actions/setup-node@").length - 1;
    expect(setupNodes).toBeGreaterThan(0);
    expect(body.match(/^\s+package-manager-cache: false\s*$/gm) ?? []).toHaveLength(setupNodes);
  });

  it.each(["build-cli", "release"])("job %s runs no install scripts", (id) => {
    const installs = runs(id).filter((command) => /\b(pnpm|npm) (install|i|add|ci)\b/.test(command));
    expect(installs.length).toBeGreaterThan(0);
    for (const command of installs) expect(command).toMatch(/(^|\s)--ignore-scripts(\s|$)/);
  });

  it("build-cli installs only the CLI's packages, stages, checks the staged bytes and uploads them", () => {
    expect(job("build-cli")).toMatch(/^\s+persist-credentials: false\s*$/m);
    expect(runs("build-cli")).toEqual([
      "pnpm install --frozen-lockfile --ignore-scripts --filter @defied/forge-cli...",
      "node scripts/publish-cli.mjs --pack",
      "pnpm --filter @defied/forge-cli exec vitest run test/bundle.test.ts",
      "pnpm --filter @defied/forge-cli exec vitest run --config vitest.build.config.ts test/pack.e2e.test.ts",
    ]);
    expect(job("build-cli").match(/^\s+FORGE_PACKAGE_DIR: \.release\/package\s*$/gm) ?? []).toHaveLength(2);
    expect(job("build-cli")).toMatch(/upload-artifact@[\s\S]*name: cli-package[\s\S]*path: \.release\/package/);
  });

  it("verify no longer packs or uploads", () => {
    expect(job("verify")).not.toMatch(/publish-cli|upload-artifact|cli-package/);
    expect(runs("verify")).toContain("pnpm turbo run check-types test");
  });

  it("release downloads cli-package, builds nothing and publishes with --from-stage", () => {
    expect(job("release")).toMatch(/download-artifact@[\s\S]*name: cli-package[\s\S]*path: \.release\/package/);
    expect(job("release")).toMatch(/^\s+publish: node scripts\/publish-cli\.mjs --from-stage\s*$/m);
    expect(job("release")).not.toMatch(/--pack\b|\btsup\b|\bturbo\b|pnpm (run )?build|--filter \S+ build/);
    expect(job("release")).not.toMatch(/upload-artifact/);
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
 * `publish-cli.mjs --from-stage` as the release job runs it, on a temporary stage (FORGE_STAGE_DIR), with fake `npm`
 * and `pnpm` first on PATH that only record their arguments: nothing can reach the registry or create tags.
 */
describe("publish-cli.mjs --from-stage", () => {
  const windows = process.platform === "win32";
  let dir = "";
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  async function setUp(tamper: (stage: string) => void) {
    dir = mkdtempSync(join(tmpdir(), "forge-from-stage-"));
    const stage = join(dir, "stage");
    const bin = join(dir, "bin");
    const log = join(dir, "calls.log");
    mkdirSync(join(stage, "dist"), { recursive: true });
    mkdirSync(bin);
    const publish = (await import(pathToFileURL(join(ROOT, "scripts", "publish-cli.mjs")).href)) as {
      computeManifest: () => Record<string, unknown>;
      manifestText: (manifest: Record<string, unknown>) => string;
    };
    const licenses = (await import(pathToFileURL(join(ROOT, "scripts", "third-party-licenses.mjs")).href)) as {
      thirdPartyLicenses: (cliDir: string) => string;
    };
    writeFileSync(join(stage, "dist", "index.js"), "#!/usr/bin/env node\n");
    copyFileSync(join(CLI, "README.md"), join(stage, "README.md"));
    copyFileSync(join(CLI, "LICENSE"), join(stage, "LICENSE"));
    writeFileSync(join(stage, "THIRD_PARTY_LICENSES.md"), licenses.thirdPartyLicenses(CLI));
    writeFileSync(join(stage, "package.json"), publish.manifestText(publish.computeManifest()));
    tamper(stage);
    for (const tool of ["npm", "pnpm"]) {
      if (windows) {
        writeFileSync(join(bin, `${tool}.cmd`), `@echo off\r\necho ${tool} %*>>"${log}"\r\nexit /b 1\r\n`);
      } else {
        writeFileSync(join(bin, tool), `#!/bin/sh\necho "${tool} $*" >> '${log}'\nexit 1\n`);
        chmodSync(join(bin, tool), 0o755);
      }
    }
    const pathKey = Object.keys(process.env).find((key) => key.toUpperCase() === "PATH") ?? "PATH";
    const run = spawnSync(process.execPath, [join(ROOT, "scripts", "publish-cli.mjs"), "--from-stage"], {
      cwd: ROOT,
      encoding: "utf8",
      env: { ...process.env, [pathKey]: `${bin}${delimiter}${process.env[pathKey] ?? ""}`, FORGE_STAGE_DIR: stage },
      timeout: 60_000,
    });
    return { run, calls: existsSync(log) ? readFileSync(log, "utf8") : "" };
  }

  it("refuses a tampered stage before npm runs at all", async () => {
    const { run, calls } = await setUp((stage) => {
      const manifest = JSON.parse(readFileSync(join(stage, "package.json"), "utf8")) as Record<string, unknown>;
      writeFileSync(
        join(stage, "package.json"),
        `${JSON.stringify({ ...manifest, scripts: { prepublishOnly: "node dist/index.js" } }, null, 2)}\n`,
      );
    });
    expect(run.status).not.toBe(0);
    expect(run.stderr).toMatch(/refusing to publish .*package\.json differs/s);
    expect(calls).toBe("");
  });

  // The control: an untampered stage reaches the fake npm (view, then publish), so the test above can see a call.
  it("reaches npm publish, with --ignore-scripts, for the stage this checkout writes", async () => {
    const { calls } = await setUp(() => {});
    expect(calls).toMatch(/^npm view /m);
    expect(calls).toMatch(/^npm publish .*--ignore-scripts/m);
  });
});
