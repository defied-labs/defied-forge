import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type EmbeddedLicense, installTool, runTool, toolLicense } from "./sync-tools.ts";
import { PRISM_CLI_VERSION, PRISM_COMPONENTS, VERSIONS } from "./versions.ts";

/**
 * Build-time only (scripts/sync-prism.mts and the opt-in snapshot test): runs the
 * pinned prism-cli (installed from sync-tools/prism's lockfile) in a scratch project
 * and returns where its output landed. Needs the network. Caller removes `dir`.
 */
export function prismSnapshot(): { dir: string; version: string; components: string[]; license: EmbeddedLicense } {
  const tool = installTool("prism");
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
    runTool(tool, "@defied/prism-cli", args, dir);
    const components = readdirSync(join(dir, "src/components/ui"))
      .filter((file) => file.endsWith(".tsx"))
      .sort();
    // Kept in licenses/defied-prism.json: the components are Prism's code, embedded in the CLI.
    const license = toolLicense(tool, "@defied/prism-cli", "Defied Prism");
    return { dir, version: PRISM_CLI_VERSION, components, license };
  } catch (error) {
    rmSync(dir, { recursive: true, force: true });
    throw error;
  } finally {
    rmSync(tool, { recursive: true, force: true });
  }
}
