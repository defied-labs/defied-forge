import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type EmbeddedLicense, installTool, runTool, toolLicense } from "./sync-tools.ts";
import { NPM_VERSION, SHADCN_CLI_VERSION, SHADCN_COMPONENTS, VERSIONS } from "./versions.ts";

/** Files the snapshot keeps, relative to the project root (components are listed separately). */
export const SHADCN_FILES = ["components.json", "src/lib/utils.ts", "src/app/globals.css"] as const;

export type ShadcnSnapshot = Readonly<{
  dir: string;
  version: string;
  components: string[];
  /** Every dependency the CLI added to package.json (names only: versions are pinned in versions.ts). */
  dependencies: string[];
  /** Kept in licenses/shadcn-ui.json: the components are shadcn/ui's code, embedded in the CLI. */
  license: EmbeddedLicense;
}>;

type Manifest = Readonly<{ dependencies?: Record<string, string>; devDependencies?: Record<string, string> }>;

/**
 * The scratch project's package.json. shadcn picks the package manager it installs with by walking up from here
 * (lockfiles, then this field): naming npm stops the search in this folder, so a pnpm or bun lockfile in a parent of
 * the temp folder can't switch it to a manager that ignores npm_config_before (the 7-day floor, sync-tools.ts).
 */
export function scratchPackageJson() {
  return {
    name: "shadcn-snapshot",
    private: true,
    packageManager: `npm@${NPM_VERSION}`,
    dependencies: { next: VERSIONS.next, react: VERSIONS.react, "react-dom": VERSIONS["react-dom"] },
    devDependencies: {
      tailwindcss: VERSIONS.tailwindcss,
      "@tailwindcss/postcss": VERSIONS["@tailwindcss/postcss"],
      typescript: VERSIONS.typescript,
    },
  };
}

/** A registry version or a ^/~ range of one: what npm's `before` applies to. */
const REGISTRY_SPEC = /^[\^~]?\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

/** `name@spec` for every dependency not taken from the registry by version (URLs, git, files, aliases, tags). */
export function unpinnedSpecs(pkg: Manifest): string[] {
  return Object.entries({ ...pkg.dependencies, ...pkg.devDependencies })
    .filter(([, spec]) => !REGISTRY_SPEC.test(spec))
    .map(([name, spec]) => `${name}@${spec}`);
}

/** The smallest Next + Tailwind 4 project `shadcn init` accepts, at the versions generated projects use. */
function writeScratchProject(dir: string): void {
  writeFileSync(join(dir, "package.json"), JSON.stringify(scratchPackageJson()));
  writeFileSync(join(dir, "tsconfig.json"), JSON.stringify({ compilerOptions: { paths: { "@/*": ["./src/*"] } } }));
  writeFileSync(join(dir, "postcss.config.mjs"), 'export default { plugins: { "@tailwindcss/postcss": {} } };\n');
  writeFileSync(join(dir, "next.config.ts"), "export default {};\n");
  mkdirSync(join(dir, "src/app"), { recursive: true });
  writeFileSync(join(dir, "src/app/globals.css"), '@import "tailwindcss";\n');
}

/**
 * Build-time only (scripts/sync-shadcn.mts and the opt-in snapshot test): runs the pinned shadcn CLI (installed from
 * sync-tools/shadcn's lockfile) in a scratch Next project and returns where its output landed. Needs the network: the
 * CLI also installs the components' dependencies (install scripts off, src/sync-tools.ts). Caller removes `dir`.
 */
export function shadcnSnapshot(): ShadcnSnapshot {
  const tool = installTool("shadcn");
  const dir = mkdtempSync(join(tmpdir(), "forge-shadcn-"));
  try {
    writeScratchProject(dir);
    const args = ["init", "--base", "radix", "--no-monorepo", "--no-rtl", "--yes", ...SHADCN_COMPONENTS];
    runTool(tool, "shadcn", args, dir);
    const components = readdirSync(join(dir, "src/components/ui"))
      .filter((file) => file.endsWith(".tsx"))
      .sort();
    const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as Manifest;
    const unpinned = unpinnedSpecs(pkg);
    if (unpinned.length > 0) throw new Error(`shadcn added dependencies not from the registry: ${unpinned.join(", ")}`);
    const scratch = new Set(["next", "react", "react-dom", "tailwindcss", "@tailwindcss/postcss", "typescript"]);
    const dependencies = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies })
      .filter((name) => !scratch.has(name))
      .sort();
    const license = toolLicense(tool, "shadcn", "shadcn/ui");
    return { dir, version: SHADCN_CLI_VERSION, components, dependencies, license };
  } catch (error) {
    rmSync(dir, { recursive: true, force: true });
    throw error;
  } finally {
    rmSync(tool, { recursive: true, force: true });
  }
}
