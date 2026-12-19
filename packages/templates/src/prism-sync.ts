import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PRISM_CLI_VERSION, PRISM_COMPONENTS, VERSIONS } from "./versions.ts";

/**
 * Build-time only (scripts/sync-prism.mts and the opt-in snapshot test): runs the
 * pinned prism-cli in a scratch project and returns where its output landed.
 * Needs the network (npx downloads the CLI). Caller removes `dir`.
 */
export function prismSnapshot(): { dir: string; version: string; components: string[] } {
  const dir = mkdtempSync(join(tmpdir(), "forge-prism-"));
  try {
    writeFileSync(
      join(dir, "package.json"),
      JSON.stringify({
        name: "prism-snapshot",
        private: true,
        dependencies: { react: VERSIONS.react, tailwindcss: VERSIONS.tailwindcss },
      }),
    );
    const args = [
      "--yes",
      `@defied/prism-cli@${PRISM_CLI_VERSION}`,
      "init",
      "--yes",
      "--framework",
      "react",
      "--style",
      "tailwind",
      "--package-manager",
      "npm",
      // The scratch project has no src/: since 0.5 prism-cli would write to components/ui.
      "--components-path",
      "src/components/ui",
      "--no-install",
      "--add",
      ...PRISM_COMPONENTS,
    ];
    // npx is npx.cmd on Windows, which Node only spawns through a shell. Every argument is a constant.
    const result = spawnSync("npx", args, { cwd: dir, encoding: "utf8", shell: process.platform === "win32" });
    if (result.status !== 0) throw new Error(`prism-cli failed (${result.status}):\n${result.stderr || result.stdout}`);
    const components = readdirSync(join(dir, "src/components/ui"))
      .filter((file) => file.endsWith(".tsx"))
      .sort();
    return { dir, version: PRISM_CLI_VERSION, components };
  } catch (error) {
    rmSync(dir, { recursive: true, force: true });
    throw error;
  }
}
