import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SHADCN_CLI_VERSION, SHADCN_COMPONENTS, VERSIONS } from "./versions.ts";

/** Files the snapshot keeps, relative to the project root (components are listed separately). */
export const SHADCN_FILES = ["components.json", "src/lib/utils.ts", "src/app/globals.css"] as const;

export type ShadcnSnapshot = Readonly<{
  dir: string;
  version: string;
  components: string[];
  /** Every dependency the CLI added to package.json (names only: versions are pinned in versions.ts). */
  dependencies: string[];
}>;

/** The smallest Next + Tailwind 4 project `shadcn init` accepts, at the versions generated projects use. */
function writeScratchProject(dir: string): void {
  const pkg = {
    name: "shadcn-snapshot",
    private: true,
    dependencies: { next: VERSIONS.next, react: VERSIONS.react, "react-dom": VERSIONS["react-dom"] },
    devDependencies: {
      tailwindcss: VERSIONS.tailwindcss,
      "@tailwindcss/postcss": VERSIONS["@tailwindcss/postcss"],
      typescript: VERSIONS.typescript,
    },
  };
  writeFileSync(join(dir, "package.json"), JSON.stringify(pkg));
  writeFileSync(join(dir, "tsconfig.json"), JSON.stringify({ compilerOptions: { paths: { "@/*": ["./src/*"] } } }));
  writeFileSync(join(dir, "postcss.config.mjs"), 'export default { plugins: { "@tailwindcss/postcss": {} } };\n');
  writeFileSync(join(dir, "next.config.ts"), "export default {};\n");
  mkdirSync(join(dir, "src/app"), { recursive: true });
  writeFileSync(join(dir, "src/app/globals.css"), '@import "tailwindcss";\n');
}

/**
 * Build-time only (scripts/sync-shadcn.mts and the opt-in snapshot test): runs the pinned shadcn CLI in a scratch
 * Next project and returns where its output landed. Needs the network (npx downloads the CLI, which also installs
 * the components' dependencies). Caller removes `dir`.
 */
export function shadcnSnapshot(): ShadcnSnapshot {
  const dir = mkdtempSync(join(tmpdir(), "forge-shadcn-"));
  try {
    writeScratchProject(dir);
    const args = [
      "--yes",
      `shadcn@${SHADCN_CLI_VERSION}`,
      "init",
      "--base",
      "radix",
      "--no-monorepo",
      "--no-rtl",
      "--yes",
      ...SHADCN_COMPONENTS,
    ];
    // npx is npx.cmd on Windows, which Node only spawns through a shell. Every argument is a constant.
    // CI=1 and no stdin: the CLI must never wait on a prompt.
    const result = spawnSync("npx", args, {
      cwd: dir,
      encoding: "utf8",
      input: "",
      env: { ...process.env, CI: "1" },
      shell: process.platform === "win32",
    });
    if (result.status !== 0) throw new Error(`shadcn failed (${result.status}):\n${result.stderr || result.stdout}`);
    const components = readdirSync(join(dir, "src/components/ui"))
      .filter((file) => file.endsWith(".tsx"))
      .sort();
    const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as Record<string, Record<string, string>>;
    const scratch = new Set(["next", "react", "react-dom", "tailwindcss", "@tailwindcss/postcss", "typescript"]);
    const dependencies = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies })
      .filter((name) => !scratch.has(name))
      .sort();
    return { dir, version: SHADCN_CLI_VERSION, components, dependencies };
  } catch (error) {
    rmSync(dir, { recursive: true, force: true });
    throw error;
  }
}
