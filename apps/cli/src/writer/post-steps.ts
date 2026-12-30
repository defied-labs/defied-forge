import { type ChildProcess, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, readdirSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import type { Readable } from "node:stream";
import { stripVTControlCharacters } from "node:util";
import type { PackageManager } from "@defied-forge/stack-config";
import {
  childEnv,
  GIT_RUN_VARIABLE,
  type GitRun,
  type RunFolders,
  resolveCommand,
  spawnPlan,
  stopTree,
} from "../spawn.js";

export type StepOutcome = Readonly<{ status: "done" | "skipped" | "failed"; detail: string }>;

export const INITIAL_COMMIT = "Initial commit from Defied Forge";

/** Git commands take well under a second; this covers slow disks and antivirus scans. */
const GIT_TIMEOUT_MS = 60_000;
/** A cold install of the biggest stack on a slow network. */
const INSTALL_TIMEOUT_MS = 10 * 60_000;
/** How long a finished command's output may stay open (a background job it left behind holds it) before we move on. */
const OUTPUT_GRACE_MS = 1_000;
/** How much of a command's output is kept, from its end: a looping hook can print gigabytes. */
const MAX_OUTPUT = 64 * 1024;

/**
 * Variables that point git at a particular repository. Set when the CLI runs from a git hook or a
 * bare-repository setup, they would send init, add and commit to that repository, not the new one.
 */
const GIT_LOCATION_VARIABLES = new Set([
  "GIT_DIR",
  "GIT_WORK_TREE",
  "GIT_INDEX_FILE",
  "GIT_OBJECT_DIRECTORY",
  "GIT_ALTERNATE_OBJECT_DIRECTORIES",
  "GIT_COMMON_DIR",
  "GIT_NAMESPACE",
  "GIT_PREFIX",
  "GIT_REFERENCE_BACKEND",
]);

function gitEnv(): Record<string, string> {
  return Object.fromEntries(
    Object.entries(childEnv()).filter(([key]) => !GIT_LOCATION_VARIABLES.has(key.toUpperCase())),
  );
}

type Spawned = Readonly<{
  code: number | null;
  stdout: string;
  stderr: string;
  missing: boolean;
  /** Stopped, with every process it started, because it ran past its limit. */
  timedOut: boolean;
}>;

type StepOptions = Readonly<{ timeoutMs?: number }>;

type RunOptions = Readonly<{
  timeoutMs: number;
  /** Show the child's output to the user instead of capturing it. */
  inherit?: boolean;
  /** Set for git: its environment, and how to find what its hooks start. */
  gitRun?: GitRun;
}>;

/** Where commands are never taken from, even when PATH lists it (see spawn.ts). */
function runFolders(target: string): RunFolders {
  return { cwd: process.cwd(), target };
}

/** How a command ended, before its output is added; `stderr` only when it says why the command never ran. */
type Ended = Readonly<{ code: number | null; missing: boolean; stderr?: string }>;

function endedBy(error: unknown): Ended {
  const { message } = error as Error;
  return { code: null, stderr: message ?? String(error), missing: false };
}

/** The longest path Windows starts a program in (MAX_PATH, less its final separator and NUL). */
const WINDOWS_MAX_CWD = 258;

/**
 * Why nothing can start in `cwd`, if that is so. Node reports it as the *command's* ENOENT, which reads as "git isn't
 * installed" (and, on Windows, as ENOTCONN on the pipes).
 */
function unusableFolder(cwd: string): string | undefined {
  if (!existsSync(cwd)) return `${cwd} doesn't exist`;
  if (process.platform === "win32" && cwd.length > WINDOWS_MAX_CWD)
    return `the folder's path is too long for Windows to start a program in (${cwd.length} characters, the limit is ${WINDOWS_MAX_CWD}). Move the project to a shorter path`;
  return undefined;
}

/** Starts `command` resolved from PATH only (see spawn.ts: never the current folder), or says why it can't. */
function start(
  command: string,
  args: readonly string[],
  cwd: string,
  folders: RunFolders,
  { inherit = false, gitRun }: RunOptions,
): { child: ChildProcess } | { ended: Ended } {
  try {
    const resolved = resolveCommand(command, process.env, process.platform, folders);
    if (resolved === undefined)
      return { ended: { code: null, stderr: `${command} was not found on PATH`, missing: true } };
    const unusable = unusableFolder(cwd);
    if (unusable !== undefined) return { ended: { code: null, stderr: unusable, missing: false } };
    const plan = spawnPlan(resolved, args);
    // cmd.exe can't use a \\server\share folder: it would run the command in C:\Windows instead, and may "succeed".
    if (plan.windowsVerbatimArguments && cwd.startsWith("\\\\")) {
      const stderr = `${basename(resolved)} can't run in a network folder (${cwd}). Map the share to a drive letter and run it from there`;
      return { ended: { code: null, stderr, missing: false } };
    }
    const child = spawn(plan.file, plan.args, {
      cwd,
      env: gitRun ? { ...gitRun.env, [GIT_RUN_VARIABLE]: gitRun.id } : childEnv(),
      stdio: inherit ? ["ignore", "inherit", "inherit"] : ["ignore", "pipe", "pipe"],
      windowsHide: true,
      windowsVerbatimArguments: plan.windowsVerbatimArguments,
    });
    return { child };
  } catch (error) {
    return { ended: endedBy(error) };
  }
}

/** Collects the last MAX_OUTPUT characters of a stream; the returned function reads them. */
function keepEnd(stream: Readable | null): () => string {
  let kept = "";
  stream?.on("data", (chunk: Buffer) => {
    kept = (kept + chunk.toString()).slice(-MAX_OUTPUT);
  });
  return () => kept;
}

/** Waits for `child` to end, or stops it and everything it started once `timeoutMs` has passed. Settles once. */
function outcome(
  child: ChildProcess,
  folders: RunFolders,
  { timeoutMs, gitRun }: Pick<RunOptions, "timeoutMs" | "gitRun">,
): Promise<Spawned> {
  const stdout = keepEnd(child.stdout);
  const stderr = keepEnd(child.stderr);
  return new Promise((resolve) => {
    let settled = false;
    let timedOut = false;
    let timer: NodeJS.Timeout | undefined;
    const settle = (ended: Ended) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ stdout: stdout(), stderr: stderr(), timedOut, ...ended });
    };
    // The pipes too: Windows may report a spawn that failed there, as ENOTCONN.
    for (const source of [child.stdout, child.stderr, child])
      source?.on("error", (error: Error) => settle(endedBy(error)));
    // Processes that outlive the command may still hold its pipes: don't let them keep the CLI alive.
    const finish = (code: number | null) => {
      child.stdout?.destroy();
      child.stderr?.destroy();
      child.unref();
      settle({ code, missing: false });
    };
    // Once timed out, only the timer settles: that is when the whole tree is stopped.
    child.on("close", (code) => {
      if (!timedOut) settle({ code, missing: false });
    });
    child.on("exit", (code) => {
      if (timedOut) return;
      clearTimeout(timer);
      timer = setTimeout(() => finish(code), OUTPUT_GRACE_MS);
    });
    timer = setTimeout(async () => {
      timedOut = true;
      await stopTree(child, folders, { gitRun });
      finish(null);
    }, timeoutMs);
  });
}

/**
 * Runs `command` to its end. Never rejects and never throws: every failure (missing command, a cwd nothing can
 * start in, broken pipes) becomes a result the caller turns into a message, and so does running past `timeoutMs`.
 */
async function run(
  command: string,
  args: readonly string[],
  cwd: string,
  folders: RunFolders,
  options: RunOptions,
): Promise<Spawned> {
  const started = start(command, args, cwd, folders, options);
  if ("ended" in started) return { stdout: "", stderr: "", timedOut: false, ...started.ended };
  return outcome(started.child, folders, options);
}

/**
 * Whether npm or bun could take `manifest` (a package.json) as a workspace root: it has a `workspaces` field. One we
 * can't read as JSON counts too, since a package manager may be more lenient.
 */
function declaresWorkspaces(manifest: string): boolean {
  if (!existsSync(manifest)) return false;
  try {
    const parsed: unknown = JSON.parse(readFileSync(manifest, "utf8"));
    return typeof parsed === "object" && parsed !== null && "workspaces" in parsed;
  } catch {
    return true;
  }
}

/**
 * The nearest file above the project that makes npm, pnpm or bun treat its folder as the workspace root, so that
 * `install` there runs the root's lifecycle scripts (a cloned repository's code). A plain package.json isn't one, and
 * doesn't stop the search: npm looks past it as well. Both the path as typed and the real one are searched: pnpm
 * follows links.
 */
function enclosingWorkspaceFile(dir: string): string | undefined {
  const typed = resolve(dir);
  return workspaceFileAbove(typed) ?? workspaceFileAbove(realPath(typed));
}

/** `dir` with its links followed; as it is when that fails (a missing folder, a drive that doesn't support it). */
function realPath(dir: string): string {
  try {
    return realpathSync.native(dir);
  } catch {
    return dir;
  }
}

function workspaceFileAbove(dir: string): string | undefined {
  let folder = dirname(dir);
  for (;;) {
    const manifest = join(folder, "package.json");
    if (declaresWorkspaces(manifest)) return manifest;
    const pnpmWorkspace = join(folder, "pnpm-workspace.yaml");
    if (existsSync(pnpmWorkspace)) return pnpmWorkspace;
    const parent = dirname(folder);
    if (parent === folder) return undefined;
    folder = parent;
  }
}

/** `<pm> install` in the new project, with its progress shown to the user. */
export async function installDependencies(
  dir: string,
  packageManager: PackageManager,
  { timeoutMs = INSTALL_TIMEOUT_MS }: StepOptions = {},
): Promise<StepOutcome> {
  const enclosing = enclosingWorkspaceFile(dir);
  if (enclosing !== undefined) {
    return {
      status: "skipped",
      detail: `Dependencies not installed: ${enclosing} is above the project, and ${packageManager} could make that folder the workspace root and run its scripts. Run \`${packageManager} install\` yourself once you trust it, or move the project out.`,
    };
  }
  const result = await run(packageManager, ["install"], dir, runFolders(dir), {
    inherit: true,
    timeoutMs,
  });
  if (result.code === 0) return { status: "done", detail: `Installed dependencies with ${packageManager}.` };
  if (result.missing)
    return {
      status: "failed",
      detail: `${packageManager} was not found. Install it, then run \`${packageManager} install\`.`,
    };
  if (result.timedOut)
    return {
      status: "failed",
      detail: `\`${packageManager} install\` didn't finish within ${duration(timeoutMs)} and was stopped. Check your network, then run it again.`,
    };
  // Never started: nothing was printed above, so the reason goes here.
  if (result.code === null && result.stderr !== "")
    return failed(`\`${packageManager} install\` couldn't start: ${result.stderr}`);
  return {
    status: "failed",
    detail: `\`${packageManager} install\` failed (exit ${result.code ?? "?"}). Fix the error above and run it again.`,
  };
}

type Git = (args: readonly string[], cwd?: string) => Promise<Spawned>;

const failed = (detail: string): StepOutcome => ({ status: "failed", detail });

/**
 * `git init` + one commit on `main`. Skipped inside an existing repository (the project
 * becomes part of it) and when git isn't installed. A failed commit (no user.name, a
 * signing error) keeps the initialized repository and says how to finish.
 */
export async function initGit(dir: string, { timeoutMs = GIT_TIMEOUT_MS }: StepOptions = {}): Promise<StepOutcome> {
  const folders = runFolders(dir);
  const gitRun: GitRun = { id: randomUUID(), env: gitEnv() };
  const git: Git = (args, cwd = dir) => run("git", args, cwd, folders, { timeoutMs, gitRun });

  const inside = await git(["rev-parse", "--is-inside-work-tree"], dirname(dir));
  if (inside.missing) return { status: "skipped", detail: "git was not found, so no repository was created." };
  if (inside.timedOut)
    return failed(`${describeFailure("git rev-parse", inside, timeoutMs)}, so no repository was created.`);
  if (inside.code === 0 && inside.stdout.trim() === "true") {
    return { status: "skipped", detail: "Already inside a git repository, so no new one was created." };
  }
  return (await stageProject(git, dir, timeoutMs)) ?? (await commitProject(git, dir, timeoutMs));
}

/** A new repository on `main` with every file staged; the outcome only when a step fails. */
async function stageProject(git: Git, dir: string, timeoutMs: number): Promise<StepOutcome | undefined> {
  const steps = [
    ["init"],
    // Not `init --initial-branch=main`: git before 2.28 refuses it.
    ["symbolic-ref", "HEAD", "refs/heads/main"],
    ["add", "--all"],
  ];
  for (const [index, args] of steps.entries()) {
    const step = await git(args);
    if (step.code === 0) continue;
    const failure = describeFailure(`git ${args[0]}`, step, timeoutMs);
    if (!step.timedOut) return failed(failure);
    removeLocks(dir);
    const left = steps.slice(index).map((each) => `\`git ${each.join(" ")}\``);
    return failed(`${failure}. Run ${left.join(", then ")}, then commit.`);
  }
  return undefined;
}

async function commitProject(git: Git, dir: string, timeoutMs: number): Promise<StepOutcome> {
  const done = `Initialized a git repository with "${INITIAL_COMMIT}".`;
  // --no-verify: the user's global hooks are written for their own repositories, not a fresh scaffold.
  const commit = await git(["commit", "--quiet", "--no-verify", "--message", INITIAL_COMMIT]);
  if (commit.code === 0) return { status: "done", detail: done };
  if (commit.timedOut) {
    removeLocks(dir);
    const made = await git(["rev-parse", "--verify", "--quiet", "HEAD"]);
    if (made.code === 0) {
      const detail = `${done} Your post-commit hook didn't finish within ${duration(timeoutMs)} and was stopped.`;
      return { status: "done", detail };
    }
    const failure = describeFailure("git commit", commit, timeoutMs);
    return failed(
      `Repository initialized, but ${failure}: a git hook, or a signing key's passphrase, may be waiting. Commit yourself to finish.`,
    );
  }
  const reason = "Repository initialized, but the first commit failed:";
  if (await lacksIdentity(git))
    return failed(`${reason} git doesn't know who you are. Set git user.name and user.email, then commit.`);
  return failed(`${reason} ${gitError(commit)}\nFix it, then commit.`);
}

/** Asked of git, not read from its error message, which is translated. */
async function lacksIdentity(git: Git): Promise<boolean> {
  const idents = [await git(["var", "GIT_AUTHOR_IDENT"]), await git(["var", "GIT_COMMITTER_IDENT"])];
  return idents.some(({ code, timedOut }) => code !== 0 && !timedOut);
}

/**
 * A git killed outright can't remove its locks (index, HEAD, the branch...), and the user's own
 * add or commit would then fail. Every lock here is ours: this run created the repository.
 */
function removeLocks(dir: string) {
  for (const lock of lockFiles(join(dir, ".git"))) {
    try {
      rmSync(lock, { force: true });
    } catch {
      // Held by another program: git's own error names the file and says to remove it.
    }
  }
}

function lockFiles(gitFolder: string): string[] {
  try {
    return readdirSync(gitFolder, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith(".lock"))
      .map((entry) => join(entry.parentPath, entry.name));
  } catch {
    return []; // Stopped before the folder existed.
  }
}

function describeFailure(command: string, result: Spawned, timeoutMs: number): string {
  if (result.timedOut) return `${command} didn't finish within ${duration(timeoutMs)} and was stopped`;
  return `${command} failed: ${gitError(result)}`;
}

const MAX_ERROR_LINES = 8;
const MAX_LINE_LENGTH = 300;

/** What git (or gpg, or a hook) printed, without warnings and hints; the end of it, where the cause is. */
function gitError({ code, stderr }: Spawned): string {
  const lines = stripVTControlCharacters(stderr)
    .split(/\r?\n/)
    .map((line) => line.trimEnd().slice(0, MAX_LINE_LENGTH))
    .filter((line) => line !== "" && !/^(warning|hint):/.test(line));
  return lines.slice(-MAX_ERROR_LINES).join("\n") || `exit ${code ?? "?"}`;
}

function duration(ms: number): string {
  const [count, unit] = ms % 60_000 === 0 ? [ms / 60_000, "minute"] : [ms / 1_000, "second"];
  return `${count} ${unit}${count === 1 ? "" : "s"}`;
}
