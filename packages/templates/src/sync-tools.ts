import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { PRISM_CLI_VERSION, SHADCN_CLI_VERSION, VERSIONS } from "./versions.ts";

/**
 * Build-time only: the third-party CLIs the sync scripts run (shadcn, prism-cli, drizzle-kit). Each one is installed
 * from a committed lockfile in sync-tools/<tool>/ (`pnpm --filter @defied-forge/templates lock:sync-tools` after a
 * version bump), with npm's install scripts off, and run with an environment that carries no token and a home of its
 * own. They run in CI (sync-snapshots.yml); on a maintainer's machine only with FORGE_SYNC_LOCAL=1.
 */
export const SYNC_TOOLS = {
  shadcn: { shadcn: SHADCN_CLI_VERSION },
  prism: { "@defied/prism-cli": PRISM_CLI_VERSION },
  drizzle: { "drizzle-kit": VERSIONS["drizzle-kit"], "drizzle-orm": VERSIONS["drizzle-orm"] },
} as const;

export type SyncTool = keyof typeof SYNC_TOOLS;

export const SYNC_TOOLS_DIR = fileURLToPath(new URL("../sync-tools", import.meta.url));

/** sync-tools/<tool>/package.json: exact versions from versions.ts (a drift test compares them). */
export function toolManifest(tool: SyncTool) {
  return { name: `forge-sync-${tool}`, private: true, type: "module", dependencies: { ...SYNC_TOOLS[tool] } };
}

/**
 * What a sync process may see: enough to find node/npm, a temp folder and the Windows shell. Everything else
 * (GITHUB_TOKEN, NPM_TOKEN, the OIDC request variables, cloud credentials) is dropped, and the home folders are
 * replaced (syncEnv): the real home holds ~/.npmrc tokens, gh's hosts.yml and cloud credentials.
 */
export const ALLOWED: ReadonlySet<string> = new Set([
  "PATH",
  "PATHEXT",
  "TEMP",
  "TMP",
  "TMPDIR",
  "SYSTEMROOT",
  "SYSTEMDRIVE",
  "WINDIR",
  "COMSPEC",
  "LANG",
  "LC_ALL",
  "TERM",
]);

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/** No version younger than 7 days, like pnpm-workspace's minimumReleaseAge: the cut-off date npm's `before` takes. */
const weekBefore = (now: Date) => new Date(now.getTime() - WEEK_MS).toISOString();

/** npm's --before for the sync-tools lockfiles. */
export const lockBefore = (now: Date) => `--before=${weekBefore(now)}`;

/** Third-party code from the network runs on a maintainer's machine only when asked for by name. */
export function assertSyncAllowed(env: NodeJS.ProcessEnv = process.env): void {
  if (env.GITHUB_ACTIONS === "true" || env.FORGE_SYNC_LOCAL === "1") return;
  throw new Error(
    "The sync scripts run third-party CLIs from the network: they run in CI (.github/workflows/sync-snapshots.yml). " +
      "To run them on this machine anyway, set FORGE_SYNC_LOCAL=1.",
  );
}

/** The folders a home made by syncHome holds. */
const homePaths = (home: string) => ({
  appData: join(home, "AppData", "Roaming"),
  localAppData: join(home, "AppData", "Local"),
  cache: join(home, ".npm"),
  userconfig: join(home, ".npmrc"),
  globalconfig: join(home, "npmrc-global"),
});

/** Creates `<parent>/.forge-home` (folders and empty npm config files) for syncEnv and returns it. Idempotent. */
export function syncHome(parent: string): string {
  const home = join(parent, ".forge-home");
  const paths = homePaths(home);
  for (const dir of [paths.appData, paths.localAppData, paths.cache]) mkdirSync(dir, { recursive: true });
  for (const file of [paths.userconfig, paths.globalconfig]) writeFileSync(file, "");
  return home;
}

export function syncEnv(home: string, source: NodeJS.ProcessEnv = process.env, now = new Date()): NodeJS.ProcessEnv {
  const kept = Object.entries(source).filter(([name]) => ALLOWED.has(name.toUpperCase()));
  const paths = homePaths(home);
  // CI=1: the CLIs never wait on a prompt. npm_config_ignore_scripts and npm_config_before also reach the
  // `npm install` the CLIs run themselves (shadcn installs the components' dependencies, outside any lockfile).
  return {
    ...Object.fromEntries(kept),
    HOME: home,
    USERPROFILE: home,
    APPDATA: paths.appData,
    LOCALAPPDATA: paths.localAppData,
    npm_config_userconfig: paths.userconfig,
    npm_config_globalconfig: paths.globalconfig,
    npm_config_cache: paths.cache,
    CI: "1",
    npm_config_ignore_scripts: "true",
    npm_config_before: weekBefore(now),
  };
}

/** Installs a tool from its lockfile into a new temporary folder and returns it. Caller removes it. */
export function installTool(tool: SyncTool): string {
  assertSyncAllowed();
  const dir = mkdtempSync(join(tmpdir(), `forge-sync-${tool}-`));
  try {
    for (const file of ["package.json", "package-lock.json"])
      copyFileSync(join(SYNC_TOOLS_DIR, tool, file), join(dir, file));
    // npm is npm.cmd on Windows, which Node only spawns through a shell. Every argument is a constant.
    const result = spawnSync("npm", ["ci", "--ignore-scripts", "--no-audit", "--no-fund"], {
      cwd: dir,
      encoding: "utf8",
      input: "",
      env: syncEnv(syncHome(dir)),
      shell: process.platform === "win32",
    });
    if (result.status !== 0)
      throw new Error(`npm ci for ${tool} failed (${result.status}):\n${result.stderr || result.stdout}`);
    return dir;
  } catch (error) {
    rmSync(dir, { recursive: true, force: true });
    throw error;
  }
}

/** The JS file of a package's bin: its only one, or the one named like the package. */
function binOf(toolDir: string, name: string): string {
  const root = join(toolDir, "node_modules", name);
  const { bin } = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as {
    bin?: string | Record<string, string>;
  };
  const entries = typeof bin === "string" ? [bin] : Object.values(bin ?? {});
  const own = typeof bin === "object" ? bin[name.split("/").pop() ?? name] : undefined;
  const file = own ?? (entries.length === 1 ? entries[0] : undefined);
  if (!file) throw new Error(`${name} has no single bin to run`);
  return join(root, file);
}

/**
 * Runs an installed package's bin with this node (no shell, no npx: nothing resolved outside the lockfile) in `cwd`,
 * with the minimal environment and the tool folder's own home. Returns stdout; throws with the tool's output when it fails.
 */
export function runTool(toolDir: string, name: string, args: readonly string[], cwd: string): string {
  const result = spawnSync(process.execPath, [binOf(toolDir, name), ...args], {
    cwd,
    encoding: "utf8",
    input: "",
    env: syncEnv(syncHome(toolDir)),
  });
  if (result.status !== 0) throw new Error(`${name} failed (${result.status}):\n${result.stderr || result.stdout}`);
  return result.stdout;
}

/** A template source's notice, as packages/templates/licenses/<id>.json keeps it (THIRD_PARTY_LICENSES.md reads it). */
export type EmbeddedLicense = Readonly<{ name: string; from: string; license: string; text: string }>;

export const LICENSES_DIR = fileURLToPath(new URL("../licenses", import.meta.url));

/** The licence of an installed tool package, from its package.json and its LICENSE file, for the sources it writes. */
export function toolLicense(toolDir: string, name: string, sourceName: string): EmbeddedLicense {
  const root = join(toolDir, "node_modules", name);
  const { version, license } = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as {
    version: string;
    license?: string;
  };
  const file = readdirSync(root).find((entry) => /^licen[cs]e(\.(md|txt))?$/i.test(entry));
  if (!file || !license) throw new Error(`${name}@${version} ships no LICENSE file or licence field`);
  const text = readFileSync(join(root, file), "utf8").replace(/\r\n?/g, "\n").trimEnd();
  return { name: sourceName, from: `${name}@${version}`, license, text };
}

export const licenseJson = (license: EmbeddedLicense) => `${JSON.stringify(license, null, 2)}\n`;
