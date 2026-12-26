import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ALLOWED,
  assertSyncAllowed,
  installTool,
  lockBefore,
  runTool,
  SYNC_TOOLS,
  syncEnv,
  syncHome,
  toolManifest,
} from "../src/sync-tools";

/**
 * The sync scripts run third-party CLIs (shadcn, prism-cli, drizzle-kit) from the network. They run from a committed
 * lockfile (every transitive version and integrity fixed), with npm's install scripts off and an environment that
 * carries no token, whatever the caller's environment holds.
 */

const TOOLS = fileURLToPath(new URL("../sync-tools", import.meta.url));
const readJson = <T>(path: string): T => JSON.parse(readFileSync(path, "utf8")) as T;

const SECRETS = {
  GITHUB_TOKEN: "ghs_x",
  GH_TOKEN: "ghp_x",
  NPM_TOKEN: "npm_x",
  NODE_AUTH_TOKEN: "npm_y",
  ACTIONS_ID_TOKEN_REQUEST_TOKEN: "oidc",
  ACTIONS_ID_TOKEN_REQUEST_URL: "https://oidc.example",
  ACTIONS_RUNTIME_TOKEN: "runtime",
  BETTER_AUTH_SECRET: "s".repeat(40),
  AWS_SECRET_ACCESS_KEY: "aws",
  npm_config__authToken: "npm_z",
};

const HOME = join(tmpdir(), "forge-sync-home-test");

afterEach(() => {
  vi.unstubAllEnvs();
});

/** The caller's variables a sync process may see. A longer list is a decision to take here too. */
const ALLOWED_NAMES = [
  ...["PATH", "PATHEXT", "TEMP", "TMP", "TMPDIR", "SYSTEMROOT", "SYSTEMDRIVE", "WINDIR", "COMSPEC"],
  ...["LANG", "LC_ALL", "TERM"],
];

describe("syncEnv", () => {
  it("lets through exactly the names listed here", () => {
    const everything = Object.fromEntries(
      [...ALLOWED_NAMES, "SSH_AUTH_SOCK", "HTTPS_PROXY"].map((name) => [name, "x"]),
    );
    const passed = Object.entries(syncEnv(HOME, everything)).filter(([, value]) => value === "x");
    expect(passed.map(([name]) => name).sort()).toEqual([...ALLOWED_NAMES].sort());
    expect([...ALLOWED].sort()).toEqual([...ALLOWED_NAMES].sort());
  });

  // Red team, 22/12: the shadcn CLI runs its own `npm install` for the components' dependencies, outside any
  // lockfile. The same 7-day floor as the sync-tools lockfiles and pnpm's minimumReleaseAge reaches it through env.
  it("makes every npm the CLIs run refuse versions younger than 7 days, whatever the caller set", () => {
    const now = new Date("2026-12-23T10:00:00.000Z");
    const env = syncEnv(HOME, { PATH: "/usr/bin", npm_config_before: "2099-01-01" }, now);
    expect(env.npm_config_before).toBe("2026-12-16T10:00:00.000Z");
    expect(lockBefore(now)).toBe(`--before=${env.npm_config_before}`);
  });

  it("keeps no variable outside its allowlist: no token reaches a third-party CLI", () => {
    const env = syncEnv(HOME, { ...SECRETS, PATH: "/usr/bin", HOME: "/home/x" });
    for (const name of Object.keys(SECRETS)) expect(env[name], name).toBeUndefined();
    expect(env.PATH).toBe("/usr/bin");
  });

  // Red team, 21/12: the real home holds ~/.npmrc (a token), gh's hosts.yml, cloud credentials. The CLIs get a home,
  // npm config files and an npm cache of their own, whatever the caller's environment says.
  it("points every home and npm config variable at the isolated home", () => {
    const env = syncEnv(HOME, {
      PATH: "/usr/bin",
      HOME: "/home/x",
      USERPROFILE: "C:\\Users\\x",
      HOMEDRIVE: "C:",
      HOMEPATH: "\\Users\\x",
      APPDATA: "C:\\Users\\x\\AppData\\Roaming",
      LOCALAPPDATA: "C:\\Users\\x\\AppData\\Local",
      XDG_CONFIG_HOME: "/home/x/.config",
      npm_config_userconfig: "/home/x/.npmrc",
      NPM_CONFIG_GLOBALCONFIG: "/etc/npmrc",
      npm_config_cache: "/home/x/.npm",
    });
    for (const name of ["HOME", "USERPROFILE", "APPDATA", "LOCALAPPDATA"])
      expect(env[name]?.startsWith(HOME), name).toBe(true);
    for (const name of ["npm_config_userconfig", "npm_config_globalconfig", "npm_config_cache"])
      expect(env[name]?.startsWith(HOME), name).toBe(true);
    for (const name of ["HOMEDRIVE", "HOMEPATH", "XDG_CONFIG_HOME", "NPM_CONFIG_GLOBALCONFIG"])
      expect(env[name], name).toBeUndefined();
    expect(JSON.stringify(env)).not.toMatch(/home\/x|Users\\\\x|\/etc\/npmrc/);
  });

  it("turns npm's install scripts off and makes the CLIs non-interactive", () => {
    const env = syncEnv(HOME, { PATH: "/usr/bin", npm_config_ignore_scripts: "false", CI: "" });
    expect(env.npm_config_ignore_scripts).toBe("true");
    expect(env.CI).toBe("1");
  });

  it("keeps PATH whatever its case (Windows has Path)", () => {
    expect(syncEnv(HOME, { Path: "C:\\Windows" }).Path).toBe("C:\\Windows");
  });
});

describe("syncHome", () => {
  let dir = "";
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  it("creates the folders the environment names, with empty npm config files", () => {
    dir = mkdtempSync(join(tmpdir(), "forge-sync-home-"));
    const home = syncHome(dir);
    const env = syncEnv(home, { PATH: "/usr/bin" });
    for (const name of ["HOME", "APPDATA", "LOCALAPPDATA", "npm_config_cache"])
      expect(statSync(env[name] as string).isDirectory(), name).toBe(true);
    for (const name of ["npm_config_userconfig", "npm_config_globalconfig"])
      expect(readFileSync(env[name] as string, "utf8"), name).toBe("");
  });
});

// Red team, 21/12: the sync CLIs are third-party code from the network. They run in CI (sync-snapshots.yml), where the
// job holds nothing; on a maintainer's machine only when asked for by name.
describe("assertSyncAllowed", () => {
  it("refuses outside GitHub Actions unless FORGE_SYNC_LOCAL=1", () => {
    expect(() => assertSyncAllowed({})).toThrow(/FORGE_SYNC_LOCAL=1/);
    expect(() => assertSyncAllowed({ CI: "true" })).toThrow(/FORGE_SYNC_LOCAL=1/);
    expect(() => assertSyncAllowed({ FORGE_SYNC_LOCAL: "true" })).toThrow(/FORGE_SYNC_LOCAL=1/);
    expect(() => assertSyncAllowed({ GITHUB_ACTIONS: "1" })).toThrow(/FORGE_SYNC_LOCAL=1/);
  });

  it("allows GitHub Actions and an explicit FORGE_SYNC_LOCAL=1", () => {
    expect(() => assertSyncAllowed({ GITHUB_ACTIONS: "true" })).not.toThrow();
    expect(() => assertSyncAllowed({ FORGE_SYNC_LOCAL: "1" })).not.toThrow();
  });
});

// Test-authenticator, 21/12: the npm that installs third-party packages could run with every token of the caller, or
// with install scripts on, and the tests stayed green: only syncEnv was tested, not what installTool passes on.
describe("installTool", () => {
  let dir = "";
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  /** An `npm` first on PATH that records its arguments, folder and environment, then exits with `code`. */
  function fakeNpm(code = 0) {
    dir = mkdtempSync(join(tmpdir(), "forge-fake-npm-"));
    const record = join(dir, "record.json");
    const script = join(dir, "npm.cjs");
    writeFileSync(
      script,
      `require("node:fs").writeFileSync(${JSON.stringify(record)}, JSON.stringify({
  argv: process.argv.slice(2), cwd: process.cwd(), env: process.env, files: require("node:fs").readdirSync("."),
}));
console.error("registry unreachable");
process.exit(${code});
`,
    );
    if (process.platform === "win32") writeFileSync(join(dir, "npm.cmd"), `@"${process.execPath}" "${script}" %*\r\n`);
    else writeFileSync(join(dir, "npm"), `#!/bin/sh\nexec "${process.execPath}" "${script}" "$@"\n`, { mode: 0o755 });
    vi.stubEnv("PATH", `${dir}${delimiter}${process.env.PATH}`);
    vi.stubEnv("FORGE_SYNC_LOCAL", "1");
    return () => readJson<{ argv: string[]; cwd: string; env: Record<string, string>; files: string[] }>(record);
  }

  it("runs npm ci from the lockfile, without install scripts, and passes on none of the caller's variables", () => {
    const recorded = fakeNpm();
    // Names nobody listed: only an allowlist drops them all.
    const callers = {
      ...SECRETS,
      AWS_SESSION_TOKEN: "leak-aws",
      NODE_OPTIONS: "--title=leak-node",
      npm_config_registry: "https://leak.example",
      SOME_FUTURE_TOKEN: "leak-future",
    };
    for (const [name, value] of Object.entries(callers)) vi.stubEnv(name, value);
    const tool = installTool("prism");
    try {
      const { argv, cwd, env, files } = recorded();
      expect(argv).toEqual(["ci", "--ignore-scripts", "--no-audit", "--no-fund"]);
      expect(realpathSync(cwd)).toBe(realpathSync(tool));
      expect(files).toEqual(expect.arrayContaining(["package.json", "package-lock.json"]));
      for (const name of Object.keys(callers)) expect(env[name], name).toBeUndefined();
      for (const value of Object.values(callers)) expect(Object.values(env)).not.toContain(value);
      // Any other name came from the caller, whoever added it. The shell that starts npm sets a few of its own, and on
      // Windows Node gives every process these five: names of the user and machine, no secret.
      const shell = ["PROMPT", "PWD", "OLDPWD", "SHLVL", "_"];
      const windows = ["HOMEDRIVE", "HOMEPATH", "LOGONSERVER", "USERDOMAIN", "USERNAME"];
      const own = [...ALLOWED_NAMES, ...Object.keys(syncEnv(HOME, {})), ...shell];
      if (process.platform === "win32") own.push(...windows);
      const names = new Set(own.map((name) => name.toUpperCase()));
      expect(Object.keys(env).filter((name) => !names.has(name.toUpperCase()))).toEqual([]);
      expect(env.npm_config_ignore_scripts).toBe("true");
      expect(env.HOME?.startsWith(tool)).toBe(true);
    } finally {
      rmSync(tool, { recursive: true, force: true });
    }
  });

  it("never starts npm on a maintainer's machine unless asked for by name", () => {
    fakeNpm();
    vi.stubEnv("GITHUB_ACTIONS", undefined);
    vi.stubEnv("FORGE_SYNC_LOCAL", undefined);
    expect(() => installTool("prism")).toThrow(/FORGE_SYNC_LOCAL=1/);
    expect(existsSync(join(dir, "record.json"))).toBe(false);
  });

  it("a failed install throws with npm's output and removes its folder", () => {
    const recorded = fakeNpm(7);
    expect(() => installTool("prism")).toThrow(/npm ci for prism failed \(7\)[\s\S]*registry unreachable/);
    expect(existsSync(recorded().cwd)).toBe(false);
  });
});

describe("runTool", () => {
  let dir = "";
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  // A stand-in for an installed CLI that prints the environment it got.
  it("runs the package's own bin with node, in the minimal environment", () => {
    dir = mkdtempSync(join(tmpdir(), "forge-sync-tool-"));
    const pkg = join(dir, "node_modules", "fake-cli");
    mkdirSync(join(pkg, "bin"), { recursive: true });
    writeFileSync(join(pkg, "package.json"), JSON.stringify({ name: "fake-cli", bin: { fake: "bin/cli.js" } }));
    writeFileSync(
      join(pkg, "bin", "cli.js"),
      "console.log(JSON.stringify({ argv: process.argv.slice(2), env: process.env }));\n",
    );
    for (const [name, value] of Object.entries(SECRETS)) vi.stubEnv(name, value);
    const { argv, env } = JSON.parse(runTool(dir, "fake-cli", ["init", "--yes"], dir)) as {
      argv: string[];
      env: Record<string, string>;
    };
    expect(argv).toEqual(["init", "--yes"]);
    for (const name of Object.keys(SECRETS)) expect(env[name], name).toBeUndefined();
    expect(env.npm_config_ignore_scripts).toBe("true");
    expect(env.HOME?.startsWith(dir)).toBe(true);
  });

  it("throws with the tool's output when it fails", () => {
    dir = mkdtempSync(join(tmpdir(), "forge-sync-tool-"));
    const pkg = join(dir, "node_modules", "bad-cli");
    mkdirSync(pkg, { recursive: true });
    writeFileSync(join(pkg, "package.json"), JSON.stringify({ name: "bad-cli", bin: "cli.js" }));
    writeFileSync(join(pkg, "cli.js"), "console.error('registry unreachable'); process.exit(4);\n");
    expect(() => runTool(dir, "bad-cli", [], dir)).toThrow(/bad-cli failed \(4\)[\s\S]*registry unreachable/);
  });
});

describe("sync-tools lockfiles", () => {
  it.each(Object.keys(SYNC_TOOLS))("%s: package.json pins exactly the versions versions.ts pins", (tool) => {
    expect(readJson(join(TOOLS, tool, "package.json"))).toEqual(toolManifest(tool as keyof typeof SYNC_TOOLS));
  });

  // npm ci refuses a lockfile that doesn't match package.json, and every package is checked against its integrity.
  it.each(Object.keys(SYNC_TOOLS))("%s: package-lock.json fixes every package with an integrity from npm", (tool) => {
    const lock = readJson<{
      lockfileVersion: number;
      packages: Record<string, { version?: string; resolved?: string; integrity?: string; link?: boolean }>;
    }>(join(TOOLS, tool, "package-lock.json"));
    expect(lock.lockfileVersion).toBe(3);
    const { dependencies } = toolManifest(tool as keyof typeof SYNC_TOOLS);
    expect(lock.packages[""]).toMatchObject({ dependencies });
    for (const [name, version] of Object.entries(dependencies))
      expect(lock.packages[`node_modules/${name}`]?.version, name).toBe(version);
    const installed = Object.entries(lock.packages).filter(([path]) => path !== "");
    expect(installed.length).toBeGreaterThan(0);
    for (const [path, entry] of installed) {
      expect(entry.link, path).toBeUndefined();
      expect(entry.resolved, path).toMatch(/^https:\/\/registry\.npmjs\.org\//);
      expect(entry.integrity, path).toMatch(/^sha512-/);
    }
  });
});

// The sync sources must go through runTool/installTool: no npx (unlocked, full environment), no process.env.
describe("sync sources", () => {
  const sources = ["src/shadcn-sync.ts", "src/prism-sync.ts", "scripts/sync-migrations.mts"].map((file) => [
    file,
    readFileSync(fileURLToPath(new URL(`../${file}`, import.meta.url)), "utf8"),
  ]);
  it.each(sources)("%s runs no npx and passes no process.env", (_file, source) => {
    expect(source).not.toMatch(/["'`]npx["'`]/);
    expect(source).not.toMatch(/process\.env/);
    expect(source).not.toMatch(/spawnSync|execSync|execFileSync/);
    expect(source).toMatch(/installTool\(/);
  });
});

// Same rule as pnpm-workspace.yaml's minimumReleaseAge: the sync-tools lockfiles take no version younger than 7 days.
describe("lockBefore", () => {
  it("is npm's --before, 7 days before now", () => {
    expect(lockBefore(new Date("2026-12-21T16:00:00.000Z"))).toBe("--before=2026-12-14T16:00:00.000Z");
  });

  it("lock-sync-tools passes it to npm", () => {
    const script = readFileSync(fileURLToPath(new URL("../scripts/lock-sync-tools.mts", import.meta.url)), "utf8");
    expect(script).toMatch(/"--package-lock-only",[^\]]*lockBefore\(new Date\(\)\)/);
  });
});
