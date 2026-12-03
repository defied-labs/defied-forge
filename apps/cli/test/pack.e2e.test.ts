import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * What `npx @defied/forge-cli` gets: the exact tarball the release workflow publishes (scripts/publish-cli.mjs --pack),
 * installed with npm into an empty folder, then run. Online (npm installs the runtime dependencies).
 *   pnpm --filter @defied/forge-cli test:build
 */

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const MANIFEST = JSON.parse(readFileSync(join(ROOT, "apps/cli/package.json"), "utf8")) as {
  name: string;
  version: string;
};
const windows = process.platform === "win32";
let tarball = "";
let consumer = "";

beforeAll(() => {
  const packed = spawnSync(process.execPath, [join(ROOT, "scripts/publish-cli.mjs"), "--pack"], {
    cwd: ROOT,
    encoding: "utf8",
  });
  if (packed.status !== 0) throw new Error(`pack failed:\n${packed.stdout}\n${packed.stderr}`);
  tarball = packed.stdout.trim().split(/\r?\n/).at(-1) ?? "";
  consumer = mkdtempSync(join(tmpdir(), "forge-consumer-"));
  writeFileSync(join(consumer, "package.json"), JSON.stringify({ name: "consumer", private: true }));
  const installed = spawnSync("npm", ["install", tarball, "--no-audit", "--no-fund"], {
    cwd: consumer,
    encoding: "utf8",
    shell: windows,
    timeout: 5 * 60_000,
  });
  if (installed.status !== 0) throw new Error(`npm install of the tarball failed:\n${installed.stderr}`);
}, 8 * 60_000);

afterAll(() => {
  if (consumer) rmSync(consumer, { recursive: true, force: true, maxRetries: 5 });
});

const forge = (...args: string[]) =>
  spawnSync(process.execPath, [join(consumer, "node_modules/@defied/forge-cli/dist/index.js"), ...args], {
    cwd: consumer,
    encoding: "utf8",
    env: { ...process.env, NO_COLOR: "1" },
    stdio: ["ignore", "pipe", "pipe"],
  });

describe("the published package", () => {
  it("contains only dist, README, LICENSE and a manifest without internal packages", () => {
    // A relative name: GNU tar (Git for Windows) reads "C:..." as a remote host.
    const listed = spawnSync("tar", ["-tzf", basename(tarball)], { cwd: dirname(tarball), encoding: "utf8" })
      .stdout.split(/\r?\n/)
      .filter(Boolean)
      .sort();
    expect(listed).toEqual(["package/LICENSE", "package/README.md", "package/dist/index.js", "package/package.json"]);
    const manifest = JSON.parse(
      readFileSync(join(consumer, "node_modules/@defied/forge-cli/package.json"), "utf8"),
    ) as Record<string, unknown>;
    expect(manifest.devDependencies).toBeUndefined();
    expect(JSON.stringify(manifest)).not.toMatch(/workspace:|catalog:|@defied-forge\//);
  });

  it("installs its `forge` bin and prints its version", () => {
    expect(existsSync(join(consumer, "node_modules/.bin", windows ? "forge.cmd" : "forge"))).toBe(true);
    expect(forge("--version").stdout.trim()).toBe(MANIFEST.version);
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
