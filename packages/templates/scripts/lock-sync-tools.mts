/**
 * Writes sync-tools/<tool>/package.json from versions.ts and locks it (package-lock.json, every transitive version and
 * integrity) for the sync scripts:
 *   pnpm --filter @defied-forge/templates lock:sync-tools
 *
 * Run after bumping shadcn, prism-cli or drizzle in versions.ts, then commit both files. Network; installs nothing
 * and runs no package code (--package-lock-only, --ignore-scripts). test/sync-tools.test.ts fails on drift.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  lockBefore,
  SYNC_TOOLS,
  SYNC_TOOLS_DIR,
  type SyncTool,
  syncEnv,
  syncHome,
  toolManifest,
} from "../src/sync-tools.ts";

// npm reads no ~/.npmrc (a token, a registry override): a home of its own, removed at the end.
const scratch = mkdtempSync(join(tmpdir(), "forge-lock-sync-tools-"));
const home = syncHome(scratch);
try {
  for (const tool of Object.keys(SYNC_TOOLS) as SyncTool[]) {
    const dir = join(SYNC_TOOLS_DIR, tool);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "package.json"), `${JSON.stringify(toolManifest(tool), null, 2)}\n`);
    // npm is npm.cmd on Windows, which Node only spawns through a shell. Every argument is a constant.
    const result = spawnSync(
      "npm",
      ["install", "--package-lock-only", lockBefore(new Date()), "--ignore-scripts", "--no-audit", "--no-fund"],
      {
        cwd: dir,
        encoding: "utf8",
        env: syncEnv(home),
        shell: process.platform === "win32",
      },
    );
    if (result.status !== 0) throw new Error(`locking ${tool} failed:\n${result.stderr || result.stdout}`);
    console.log(
      `Locked ${tool}: ${Object.entries(SYNC_TOOLS[tool])
        .map(([name, version]) => `${name}@${version}`)
        .join(", ")}`,
    );
  }
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
