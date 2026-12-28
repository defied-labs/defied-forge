import { execFile, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join, parse, toNamespacedPath } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resolveCommand } from "../src/spawn.js";
import { INITIAL_COMMIT, initGit, installDependencies } from "../src/writer/post-steps.js";

const BIN = fileURLToPath(new URL("../dist/index.js", import.meta.url));
const WINDOWS = process.platform === "win32";
const REAL_GIT = resolveCommand("git") ?? "";
const IDENTITY = "[user]\n\tname = Forge Test\n\temail = forge-test@example.invalid\n";

/**
 * What a git hook or the developer's shell may export. GIT_DIR and GIT_INDEX_FILE (set when tests run from a hook)
 * would send this file's own git commands to the real repository.
 */
const INHERITED_GIT = [
  ...["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_OBJECT_DIRECTORY", "GIT_ALTERNATE_OBJECT_DIRECTORIES"],
  ...["GIT_COMMON_DIR", "GIT_NAMESPACE", "GIT_PREFIX", "GIT_REFERENCE_BACKEND"],
  ...["GIT_CONFIG_PARAMETERS", "GIT_CONFIG_COUNT", "GIT_TEMPLATE_DIR"],
  ...["GIT_AUTHOR_NAME", "GIT_AUTHOR_EMAIL", "GIT_COMMITTER_NAME", "GIT_COMMITTER_EMAIL", "EMAIL"],
];

const START_FOLDER = process.cwd();

let root: string;
let project: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "defied-steps-"));
  project = join(root, "app");
  mkdirSync(project);
  writeFileSync(join(project, "README.md"), "# app\n");
  vi.stubEnv("GIT_CONFIG_GLOBAL", join(root, "gitconfig"));
  vi.stubEnv("GIT_CONFIG_NOSYSTEM", "1");
  for (const key of INHERITED_GIT) vi.stubEnv(key, undefined);
  vi.stubEnv("LC_ALL", "C"); // git's messages are translated
  gitConfig(IDENTITY);
});
afterEach(async () => {
  process.chdir(START_FOLDER);
  vi.unstubAllEnvs();
  killLeftover();
  // Windows frees a stopped process's folder a moment after the process is gone; rmSync doesn't retry on that.
  await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

function gitConfig(text: string) {
  writeFileSync(join(root, "gitconfig"), text);
}

function git(...args: string[]) {
  return spawnSync(REAL_GIT, args, { cwd: project, encoding: "utf8" }).stdout.trim();
}

/** A folder first on PATH, for fake tools. */
function binFolder(): string {
  const bin = join(root, "bin");
  mkdirSync(bin, { recursive: true });
  vi.stubEnv("PATH", `${bin}${delimiter}${process.env.PATH}`);
  return bin;
}

/**
 * A `git` that runs `script` (with `args` and `realGit` in scope) before anything else: node under git's name,
 * preloading the script. A .cmd can't stand in for git, whose arguments hold spaces.
 */
function fakeGit(script: string) {
  const bin = binFolder();
  if (WINDOWS) copyFileSync(process.execPath, join(bin, "git.exe"));
  else symlinkSync(process.execPath, join(bin, "git"));
  const preload = join(root, "fake-git.cjs");
  writeFileSync(
    preload,
    `const { spawnSync, spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
delete process.env.NODE_OPTIONS;
const args = [...(process.argv[1] ? [path.basename(process.argv[1])] : []), ...process.argv.slice(2)];
const realGit = () => process.exit(spawnSync(${JSON.stringify(REAL_GIT)}, args, { stdio: "inherit" }).status ?? 1);
${script}
`,
  );
  vi.stubEnv("NODE_OPTIONS", `--require ${JSON.stringify(slash(preload))}`);
}

/** A package manager that runs `script` in node: a .cmd shim on Windows (as the real ones are), sh elsewhere. */
function fakePackageManager(name: string, script: string) {
  const bin = binFolder();
  const file = join(root, `${name}.cjs`);
  writeFileSync(file, script);
  if (WINDOWS) writeFileSync(join(bin, `${name}.cmd`), `@"${process.execPath}" "${file}" %*\r\n`);
  else writeFileSync(join(bin, name), `#!/bin/sh\n"${process.execPath}" "${file}" "$@"\n`, { mode: 0o755 });
}

/** A folder one of whose names is long enough that Windows can't start a program in it (259 characters or more). */
function longFolder(): string {
  const folder = join(root, "a".repeat(260 - root.length));
  mkdirSync(folder);
  return folder;
}

const slash = (path: string) => path.replaceAll("\\", "/");

function script(name: string, text: string): string {
  const file = join(root, name);
  writeFileSync(file, text);
  return file;
}

/** Script text: note its pid and run on for 30 s. */
function backgroundJob(): string {
  return `require("node:fs").writeFileSync(${JSON.stringify(join(root, "pid"))}, String(process.pid)); setTimeout(() => {}, 30000);`;
}

/** A shell command line that runs `text` in node. */
function nodeCommand(name: string, text: string): string {
  return `"${slash(process.execPath)}" "${slash(script(name, text))}"`;
}

/** The user's global hooks (core.hooksPath): hook name to shell line. */
function globalHooks(hooks: Readonly<Record<string, string>>) {
  const folder = join(root, "hooks");
  mkdirSync(folder);
  for (const [name, line] of Object.entries(hooks)) {
    writeFileSync(join(folder, name), `#!/bin/sh\n${line}\n`, { mode: 0o755 });
  }
  gitConfig(`${IDENTITY}[core]\n\thooksPath = ${slash(folder)}\n`);
}

/**
 * Script text: start a child that ignores SIGTERM and outlives its parent unless the whole tree is killed, note its
 * pid, and hang. Both end by themselves after 30 s, so a failing test can't keep the run alive.
 */
function hangWithChild(): string {
  return `const child = require("node:child_process").spawn(process.execPath, ["-e", "process.on('SIGTERM', () => {}); setTimeout(() => {}, 30000)"], { stdio: "inherit" });
require("node:fs").writeFileSync(${JSON.stringify(join(root, "pid"))}, String(child.pid));
Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 30000);
process.exit(1);`;
}

function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function childPid(): number {
  const pid = Number(readFileSync(join(root, "pid"), "utf8"));
  expect(pid).toBeGreaterThan(0);
  return pid;
}

/** After a failed test, the child may still run and hold the test runner's output open. */
function killLeftover() {
  if (!existsSync(join(root, "pid"))) return;
  const pid = childPid();
  if (isRunning(pid)) process.kill(pid, "SIGKILL");
}

async function expectChildStopped() {
  const pid = childPid();
  await vi.waitFor(() => expect(isRunning(pid)).toBe(false), { timeout: 5_000 });
}

/** Pids of the running `sleep <seconds>` programs. Windows only: Git Bash's sleep has no living parent to find it by. */
async function sleepPids(seconds: number): Promise<number[]> {
  const query = `Get-CimInstance Win32_Process -Filter "Name='sleep.exe'" | Where-Object { $_.CommandLine -match ' ${seconds}$' } | ForEach-Object { $_.ProcessId }`;
  const { stdout } = await promisify(execFile)("powershell.exe", ["-NoProfile", "-Command", query]);
  return stdout.split(/\s+/).filter(Boolean).map(Number);
}

describe("initGit", () => {
  it("commits everything on main, whatever init.defaultBranch says", async () => {
    gitConfig(`${IDENTITY}[init]\n\tdefaultBranch = trunk\n`);
    expect(await initGit(project)).toEqual({
      status: "done",
      detail: `Initialized a git repository with "${INITIAL_COMMIT}".`,
    });
    expect(git("symbolic-ref", "HEAD")).toBe("refs/heads/main");
    expect(git("log", "--format=%s")).toBe(INITIAL_COMMIT);
    expect(git("status", "--porcelain")).toBe("");
  });

  it("works with git older than 2.28, which has no --initial-branch", async () => {
    fakeGit(`if (args.some((arg) => arg.startsWith("--initial-branch") || arg === "-b")) {
  process.stderr.write("error: unknown option \`initial-branch=main'\\n");
  process.exit(129);
}
realGit();`);
    expect(await initGit(project)).toMatchObject({ status: "done" });
    expect(git("symbolic-ref", "HEAD")).toBe("refs/heads/main");
  });

  it("with no git identity: keeps the repository and says to set user.name and user.email", async () => {
    gitConfig("[user]\n\tuseConfigOnly = true\n");
    const outcome = await initGit(project);
    expect(outcome.status).toBe("failed");
    expect(outcome.detail).toMatch(/^Repository initialized, but the first commit failed/);
    expect(outcome.detail).toContain("Set git user.name and user.email");
    expect(existsSync(join(project, ".git"))).toBe(true);
    expect(git("symbolic-ref", "HEAD")).toBe("refs/heads/main");
    expect(git("diff", "--cached", "--name-only")).toBe("README.md");
  });

  it("any other commit failure shows git's own error, not advice about user.name", async () => {
    gitConfig(`${IDENTITY}[commit]\n\tgpgSign = true\n[gpg]\n\tprogram = forge-no-such-gpg\n`);
    const outcome = await initGit(project);
    expect(outcome.status).toBe("failed");
    expect(outcome.detail).toContain("forge-no-such-gpg");
    expect(outcome.detail).toContain("failed to write commit object");
    expect(outcome.detail).not.toContain("user.name");
  });

  it("shows the error behind git's warnings when git add fails", async () => {
    fakeGit(`if (args[0] === "add") {
  process.stderr.write("warning: LF will be replaced by CRLF\\nfatal: \\u001b[31mdisk full\\u001b[0m\\n");
  process.exit(128);
}
realGit();`);
    expect(await initGit(project)).toEqual({ status: "failed", detail: "git add failed: fatal: disk full" });
  });

  it("skips the user's global pre-commit and commit-msg hooks", async () => {
    globalHooks({ "pre-commit": "exit 1", "commit-msg": "exit 1" });
    expect(await initGit(project)).toMatchObject({ status: "done" });
    // Control: the same hooks do stop an ordinary commit.
    const plain = spawnSync(REAL_GIT, ["commit", "--allow-empty", "-m", "x"], { cwd: project });
    expect(plain.status).not.toBe(0);
  });

  // Hangs in real git: a clean filter (git add holds index.lock while it runs) and hooks --no-verify doesn't skip.
  it("stops a git add that hangs, with everything it started, and leaves no lock behind", async () => {
    writeFileSync(join(root, "attributes"), "* filter=hang\n");
    const hang = `${slash(process.execPath)}" "${slash(script("hang.cjs", hangWithChild()))}`;
    gitConfig(
      `${IDENTITY}[core]\n\tattributesFile = ${slash(join(root, "attributes"))}\n[filter "hang"]\n\trequired = true\n\tclean = ${JSON.stringify(`"${hang}"`)}\n`,
    );
    expect(await initGit(project, { timeoutMs: 3_000 })).toEqual({
      status: "failed",
      detail: "git add didn't finish within 3 seconds and was stopped. Run `git add --all`, then commit.",
    });
    await expectChildStopped();
    gitConfig(IDENTITY);
    expect(spawnSync(REAL_GIT, ["add", "--all"], { cwd: project, encoding: "utf8" }).stderr).not.toContain(
      "index.lock",
    );
    expect(git("diff", "--cached", "--name-only")).toBe("README.md");
  });

  it("stops a commit that hangs, with everything it started, and says what may be waiting", async () => {
    globalHooks({ "prepare-commit-msg": nodeCommand("hang.cjs", hangWithChild()) });
    const outcome = await initGit(project, { timeoutMs: 3_000 });
    expect(outcome.status).toBe("failed");
    expect(outcome.detail).toContain("git commit didn't finish within 3 seconds and was stopped");
    expect(outcome.detail).toMatch(/hook.*passphrase/);
    await expectChildStopped();
    gitConfig(IDENTITY);
    expect(spawnSync(REAL_GIT, ["commit", "-qm", "mine"], { cwd: project }).status).toBe(0);
  });

  it("reports a commit that was made as made, even when a post-commit hook hangs", async () => {
    globalHooks({ "post-commit": nodeCommand("hang.cjs", hangWithChild()) });
    const outcome = await initGit(project, { timeoutMs: 3_000 });
    expect(outcome.status).toBe("done");
    expect(outcome.detail).toContain("post-commit hook");
    expect(git("log", "--format=%s")).toBe(INITIAL_COMMIT);
    await expectChildStopped();
  });

  it("doesn't wait for a background job a hook leaves behind, which holds git's output open", async () => {
    globalHooks({ "post-commit": `${nodeCommand("job.cjs", backgroundJob())} &` });
    const started = Date.now();
    expect(await initGit(project, { timeoutMs: 15_000 })).toEqual({
      status: "done",
      detail: `Initialized a git repository with "${INITIAL_COMMIT}".`,
    });
    expect(Date.now() - started).toBeLessThan(12_000);
    await vi.waitFor(() => childPid(), { timeout: 5_000 }); // The job did run; afterEach ends it.
  });

  it("removes every lock of a git that had to be killed", async () => {
    fakeGit(`if (args[0] === "add") {
  process.on("SIGTERM", () => {});
  for (const lock of ["index.lock", "refs/heads/main.lock"]) fs.writeFileSync(path.join(process.cwd(), ".git", lock), "");
  ${hangWithChild()}
}
realGit();`);
    expect(await initGit(project, { timeoutMs: 3_000 })).toMatchObject({ status: "failed" });
    expect(existsSync(join(project, ".git", "index.lock"))).toBe(false);
    expect(existsSync(join(project, ".git", "refs", "heads", "main.lock"))).toBe(false);
    await expectChildStopped();
  });

  it("never rejects when the repository is gone by the time its locks are removed", async () => {
    fakeGit(`if (args[0] === "commit") {
  fs.rmSync(path.join(process.cwd(), ".git"), { recursive: true });
  ${hangWithChild()}
}
realGit();`);
    expect(await initGit(project, { timeoutMs: 3_000 })).toMatchObject({ status: "failed" });
    await expectChildStopped();
  });

  it("names every command left to run when an earlier step hangs", async () => {
    fakeGit(`if (args[0] === "symbolic-ref") { ${hangWithChild()} }\nrealGit();`);
    expect(await initGit(project, { timeoutMs: 3_000 })).toEqual({
      status: "failed",
      detail:
        "git symbolic-ref didn't finish within 3 seconds and was stopped. Run `git symbolic-ref HEAD refs/heads/main`, then `git add --all`, then commit.",
    });
    await expectChildStopped();
  });

  it.skipIf(WINDOWS)("stops what a hook that traps SIGTERM starts next", async () => {
    globalHooks({ "prepare-commit-msg": `trap ':' TERM\nsleep 20\n${nodeCommand("job.cjs", backgroundJob())}` });
    expect(await initGit(project, { timeoutMs: 3_000 })).toMatchObject({ status: "failed" });
    await expectChildStopped();
  });

  // Git Bash starts a program from a process that exits: the program's Windows parent is gone, so taskkill can't reach it.
  it.runIf(WINDOWS)(
    "stops the program a hook is running",
    async () => {
      const seconds = 30_000 + (process.pid % 10_000); // Unique to this run, so no other sleep is counted.
      globalHooks({ "post-commit": `sleep ${seconds}` });
      const outcome = initGit(project, { timeoutMs: 10_000 });
      try {
        await vi.waitFor(async () => expect(await sleepPids(seconds)).toHaveLength(1), { timeout: 9_500 });
        expect((await outcome).detail).toContain("post-commit hook didn't finish");
        expect(await sleepPids(seconds)).toEqual([]);
      } finally {
        await outcome;
        for (const pid of await sleepPids(seconds)) process.kill(pid, "SIGKILL");
      }
    },
    60_000,
  ); // Each look at the processes starts PowerShell: slow on a busy machine.

  it("stops what a hook runs through another shell script (npx, pnpm)", async () => {
    const inner = script("inner.sh", `${nodeCommand("job.cjs", backgroundJob())}\n`);
    globalHooks({ "post-commit": `sh "${slash(inner)}"` });
    expect((await initGit(project, { timeoutMs: 3_000 })).detail).toContain("post-commit hook didn't finish");
    await expectChildStopped();
  });

  it("says the folder is missing, not git, when it is gone", async () => {
    const gone = join(root, "gone");
    const outcome = await initGit(gone);
    expect(outcome.status).toBe("failed");
    expect(outcome.detail).toContain(`${gone} doesn't exist`);
  });

  it.runIf(WINDOWS)("says the path is too long, not that git is missing", async () => {
    const long = longFolder();
    const outcome = await initGit(long);
    expect(outcome.status).toBe("failed");
    expect(outcome.detail).toMatch(/^git init failed: .*too long for Windows.*\(261 characters/);
    // Git first runs in the folder above the project: too long as well here.
    mkdirSync(join(long, "app"));
    expect((await initGit(join(long, "app"))).detail).toContain("too long for Windows");
  });

  it("keeps a flood of output out of the message", async () => {
    fakeGit(`if (args[0] === "add") { fs.writeSync(2, "fatal: " + "x".repeat(2_000_000)); process.exit(1); }
realGit();`);
    const outcome = await initGit(project);
    expect(outcome.status).toBe("failed");
    expect(outcome.detail.length).toBeLessThan(1_000);
  });

  it("creates the project's own repository when GIT_DIR points at another one", async () => {
    const other = join(root, "other.git");
    spawnSync(REAL_GIT, ["init", "--quiet", "--bare", other]);
    writeFileSync(join(other, "HEAD"), "ref: refs/heads/trunk\n");
    vi.stubEnv("GIT_DIR", other);
    vi.stubEnv("GIT_INDEX_FILE", join(root, "other-index"));
    expect(await initGit(project)).toMatchObject({ status: "done" });
    vi.stubEnv("GIT_DIR", undefined);
    vi.stubEnv("GIT_INDEX_FILE", undefined);
    expect(readFileSync(join(other, "HEAD"), "utf8")).toBe("ref: refs/heads/trunk\n");
    expect(git("log", "--format=%s")).toBe(INITIAL_COMMIT);
  });

  it("creates nothing when git can't say whether the folder is in a repository", async () => {
    fakeGit(`if (args[0] === "rev-parse") { ${hangWithChild()} }\nrealGit();`);
    expect(await initGit(project, { timeoutMs: 3_000 })).toEqual({
      status: "failed",
      detail: "git rev-parse didn't finish within 3 seconds and was stopped, so no repository was created.",
    });
    await expectChildStopped();
    expect(existsSync(join(project, ".git"))).toBe(false);
  });
});

describe("installDependencies", () => {
  it("reports the package manager's exit code", async () => {
    fakePackageManager("pnpm", "process.exit(3);");
    expect(await installDependencies(project, "pnpm")).toEqual({
      status: "failed",
      detail: "`pnpm install` failed (exit 3). Fix the error above and run it again.",
    });
  });

  it("says why the package manager couldn't start", async () => {
    // cmd.exe would expand the % in a shim's path; a script whose interpreter is a folder can't be executed.
    const bin = join(root, "100%bin");
    mkdirSync(bin);
    writeFileSync(join(bin, WINDOWS ? "pnpm.cmd" : "pnpm"), `#!${root}\n`, { mode: 0o755 });
    vi.stubEnv("PATH", `${bin}${delimiter}${process.env.PATH}`);
    const outcome = await installDependencies(project, "pnpm");
    expect(outcome.status).toBe("failed");
    expect(outcome.detail).toMatch(WINDOWS ? /couldn't start: Refusing to run/ : /couldn't start: .*EACCES/);
  });

  it("says the folder is missing, not the package manager, when it is gone", async () => {
    fakePackageManager("pnpm", "process.exit(0);");
    const gone = join(root, "gone");
    const outcome = await installDependencies(gone, "pnpm");
    expect(outcome.status).toBe("failed");
    expect(outcome.detail).toContain(`${gone} doesn't exist`);
  });

  it.runIf(WINDOWS)("says the path is too long, not that the package manager is missing", async () => {
    fakePackageManager("pnpm", "process.exit(0);");
    const outcome = await installDependencies(longFolder(), "pnpm");
    expect(outcome.status).toBe("failed");
    expect(outcome.detail).toMatch(/^`pnpm install` couldn't start: .*too long for Windows.*\(261 characters/);
  });

  // cmd.exe, which runs pnpm.cmd and npm.cmd, falls back to C:\Windows there: the install ran in it and "succeeded".
  // \\?\C:\... stands in for \\server\share, which a test can't count on: cmd.exe refuses both the same way.
  it.runIf(WINDOWS)("doesn't run a .cmd package manager in a network folder", async () => {
    fakePackageManager("pnpm", `require("node:fs").writeFileSync(${JSON.stringify(join(root, "ran"))}, "");`);
    const outcome = await installDependencies(toNamespacedPath(project), "pnpm");
    expect(outcome.status).toBe("failed");
    expect(outcome.detail).toMatch(/^`pnpm install` couldn't start: .*network folder/);
    expect(existsSync(join(root, "ran"))).toBe(false);
  });

  it("says the package manager was not found when it isn't on PATH", async () => {
    vi.stubEnv("PATH", binFolder());
    expect((await installDependencies(project, "pnpm")).detail).toMatch(/^pnpm was not found/);
  });

  // What npm, pnpm and bun do was checked with the real ones: they pass over a package.json without `workspaces`.
  it.each(["{}", '{ "name": "home", "scripts": { "preinstall": "exit 1" } }', "null"])(
    "installs below a package.json that can't be a workspace root: %s",
    async (manifest) => {
      fakePackageManager("pnpm", "process.exit(0);");
      writeFileSync(join(root, "package.json"), manifest);
      expect(await installDependencies(project, "pnpm")).toMatchObject({ status: "done" });
    },
  );

  it.each([
    ["package.json", '{ "workspaces": ["*"] }'],
    ["package.json", '{ "workspaces": { "packages": ["*"] } }'],
    ["package.json", '// not JSON, so it may say anything\n{ "workspaces": ["*"] }'],
    ["pnpm-workspace.yaml", 'packages:\n  - "*"\n'],
  ])("doesn't install below a workspace root, nor below a plain package.json inside it: %s %s", async (file, text) => {
    fakePackageManager("pnpm", "process.exit(0);");
    writeFileSync(join(root, file), text);
    const nested = join(root, "nested", "app");
    mkdirSync(nested, { recursive: true });
    writeFileSync(join(root, "nested", "package.json"), "{}");
    for (const folder of [project, nested]) {
      const outcome = await installDependencies(folder, "pnpm");
      expect(outcome.status).toBe("skipped");
      expect(outcome.detail).toContain(`${join(root, file)} is above the project`);
    }
  });

  // pnpm looks above the folder's real path, not the one that was typed.
  it("doesn't install below a workspace root reached through a link", async () => {
    fakePackageManager("pnpm", "process.exit(0);");
    mkdirSync(join(root, "workspace", "packages", "app"), { recursive: true });
    writeFileSync(join(root, "workspace", "pnpm-workspace.yaml"), 'packages:\n  - "packages/*"\n');
    symlinkSync(join(root, "workspace", "packages"), join(root, "link"), "junction");
    const outcome = await installDependencies(join(root, "link", "app"), "pnpm");
    expect(outcome.status).toBe("skipped");
    expect(outcome.detail).toContain("pnpm-workspace.yaml is above the project");
  });

  // On Windows, child.kill() alone passes this too (libuv's job object); the git tests above need the whole tree killed.
  it("stops an install that hangs, with everything it started", async () => {
    fakePackageManager("pnpm", hangWithChild());
    const outcome = await installDependencies(project, "pnpm", { timeoutMs: 3_000 });
    expect(outcome.status).toBe("failed");
    expect(outcome.detail).toContain("`pnpm install` didn't finish within 3 seconds and was stopped");
    await expectChildStopped();
  });
});

// 0.2.0 ignored every PATH entry below the folder it ran in: from the home folder npm, bun, volta and nvm "were not
// found", and from the drive's root everything.
describe("where commands come from", () => {
  it.each([
    ["the home folder, with the tools below it", () => root],
    ["the filesystem root", () => parse(root).root],
  ])("finds git and the package manager from %s", async (_label, folder) => {
    fakePackageManager("pnpm", "process.exit(0);");
    vi.stubEnv("PATH", join(root, "bin")); // The fakes only: a git or pnpm elsewhere must not hide a dropped entry.
    process.chdir(folder());
    expect(await installDependencies(project, "pnpm")).toMatchObject({ status: "done" });
    fakeGit("realGit();"); // After the install: its NODE_OPTIONS would reach the fake pnpm too.
    expect(await initGit(project)).toMatchObject({ status: "done" });
  });

  it.each([
    ["the folder it runs in", "run", "."],
    ["that folder's node_modules", "run", "node_modules/.bin"],
    ["the node_modules of a folder above it", ".", "node_modules/.bin"],
    ["a node_modules deeper in the folder it runs in", "run", "packages/x/node_modules/.bin"],
    ["the project's folder", "app", "."],
    ["a folder in the project", "app", "tools"],
    ["a folder in the project whose name starts with two dots", "app", "..tools"],
  ])("never takes the package manager from %s", async (_label, base, sub) => {
    const planted = join(root, base, sub);
    mkdirSync(planted, { recursive: true });
    mkdirSync(join(root, "run"), { recursive: true });
    fakePackageManager("pnpm", "process.exit(0);");
    copyFileSync(join(root, "bin", WINDOWS ? "pnpm.cmd" : "pnpm"), join(planted, WINDOWS ? "pnpm.cmd" : "pnpm"));
    vi.stubEnv("PATH", planted);
    process.chdir(join(root, "run"));
    expect((await installDependencies(project, "pnpm")).detail).toMatch(/^pnpm was not found/);
  });
});

describe("exit codes (built CLI)", () => {
  // Run from `root`, the parent of the fakes' folder, as from a home folder.
  function create(...args: string[]) {
    const result = spawnSync(process.execPath, [BIN, "create", "shop", "--yes", "--pm", "pnpm", ...args], {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 15_000,
      env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0" },
    });
    return { code: result.status, output: `${result.stdout}${result.stderr}`.replace(/\s+/g, " ") };
  }

  it("a failed install exits 1 and keeps the project", () => {
    fakePackageManager("pnpm", "process.exit(1);");
    const run = create("--install", "--no-git");
    expect(run.output).toContain("`pnpm install` failed (exit 1)");
    expect(run.code).toBe(1);
    expect(existsSync(join(root, "shop", "package.json"))).toBe(true);
  });

  it("exits while a hook's background job still holds git's output open", () => {
    globalHooks({ "post-commit": `${nodeCommand("job.cjs", backgroundJob())} &` });
    const run = create();
    expect(run.output).toContain("Initialized a git repository");
    expect(run.code).toBe(0);
    expect(isRunning(childPid())).toBe(true);
  });

  it("a failed first commit is a warning: exit 0, repository kept", () => {
    gitConfig("[user]\n\tuseConfigOnly = true\n");
    const run = create();
    expect(run.output).toContain("Set git user.name and user.email");
    expect(run.code).toBe(0);
    expect(existsSync(join(root, "shop", ".git"))).toBe(true);
  });
});
