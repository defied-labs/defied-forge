import { spawn } from "node:child_process";
import { existsSync, readdirSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { stripVTControlCharacters } from "node:util";
import type { PackageManager } from "@defied-forge/stack-config";
import { childEnv, resolveCommand, spawnPlan, stopTree } from "../spawn.js";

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
  env?: Record<string, string>;
}>;

/** Folders a cloned repository may control: commands are never taken from them, even when PATH lists them. */
function untrustedFolders(target: string): string[] {
  return [process.cwd(), target];
}

/**
 * Runs `command` resolved from PATH only (see spawn.ts: never the current folder).
 * Never rejects and never throws: every failure (missing command, a cwd Windows
 * can't spawn in such as an over-long path, broken pipes) becomes a result the
 * caller turns into a message, and so does running past `timeoutMs`. Settles once.
 */
function run(
  command: string,
  args: readonly string[],
  cwd: string,
  untrusted: readonly string[],
  { timeoutMs, inherit = false, env = childEnv() }: RunOptions,
) {
  return new Promise<Spawned>((resolve) => {
    let settled = false;
    let stdout = "";
    let stderr = "";
    let timer: NodeJS.Timeout | undefined;
    let timedOut = false;
    const settle = (result: Omit<Spawned, "stdout" | "stderr" | "timedOut"> & { stderr?: string }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ stdout, stderr, timedOut, ...result });
    };
    const fail = (error: unknown) => {
      const { code, message } = error as NodeJS.ErrnoException;
      settle({ code: null, stderr: message ?? String(error), missing: code === "ENOENT" });
    };
    let child: ReturnType<typeof spawn>;
    try {
      const resolved = resolveCommand(command, process.env, process.platform, untrusted);
      if (resolved === undefined) {
        settle({ code: null, stderr: `${command} was not found on PATH`, missing: true });
        return;
      }
      const plan = spawnPlan(resolved, args);
      child = spawn(plan.file, plan.args, {
        cwd,
        env,
        stdio: inherit ? ["ignore", "inherit", "inherit"] : ["ignore", "pipe", "pipe"],
        windowsHide: true,
        windowsVerbatimArguments: plan.windowsVerbatimArguments,
      });
    } catch (error) {
      fail(error);
      return;
    }
    child.stdout?.on("data", (chunk: Buffer) => {
      stdout = (stdout + chunk.toString()).slice(-MAX_OUTPUT);
    });
    child.stderr?.on("data", (chunk: Buffer) => {
      stderr = (stderr + chunk.toString()).slice(-MAX_OUTPUT);
    });
    // Windows reports a cwd it can't spawn in (path too long) as ENOTCONN on the pipes, not on the child.
    child.stdout?.on("error", fail);
    child.stderr?.on("error", fail);
    child.on("error", fail);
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
      await stopTree(child, untrusted);
      finish(null);
    }, timeoutMs);
  });
}

/**
 * Files that make npm, pnpm or bun treat a folder above the project as its workspace
 * root, so that `install` there runs the root's lifecycle scripts (a cloned repository's
 * code). The nearest one found walking up from the project's parent, if any.
 */
const WORKSPACE_ROOT_FILES = ["package.json", "pnpm-workspace.yaml"];

function enclosingWorkspaceFile(dir: string): string | undefined {
  let folder = dirname(resolve(dir));
  for (;;) {
    const found = WORKSPACE_ROOT_FILES.map((name) => join(folder, name)).find((file) => existsSync(file));
    if (found !== undefined) return found;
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
  const result = await run(packageManager, ["install"], dir, untrustedFolders(dir), {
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
  const untrusted = untrustedFolders(dir);
  const git: Git = (args, cwd = dir) => run("git", args, cwd, untrusted, { timeoutMs, env: gitEnv() });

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
