import { spawn } from "node:child_process";
import { dirname } from "node:path";
import type { PackageManager } from "@defied-forge/stack-config";

export type StepOutcome = Readonly<{ status: "done" | "skipped" | "failed"; detail: string }>;

export const INITIAL_COMMIT = "Initial commit from Defied Forge";

type Spawned = Readonly<{ code: number | null; stdout: string; stderr: string; missing: boolean }>;

type RunOptions = Readonly<{
  /** Show the child's output to the user instead of capturing it. */
  inherit?: boolean;
  /**
   * Package managers are .cmd shims on Windows, which Node only spawns through a shell.
   * A shell joins arguments unquoted, so it is used only for commands whose arguments
   * are single-word constants (`<pm> install`), never for git (its commit message has spaces).
   */
  viaShellOnWindows?: boolean;
}>;

/**
 * Never rejects and never throws: every failure (missing command, a cwd Windows
 * can't spawn in such as an over-long path, broken pipes) becomes a result the
 * caller turns into a message. Settles once.
 */
function run(
  command: string,
  args: readonly string[],
  cwd: string,
  { inherit = false, viaShellOnWindows = false }: RunOptions = {},
): Promise<Spawned> {
  return new Promise((resolve) => {
    let settled = false;
    let stdout = "";
    let stderr = "";
    const settle = (result: Spawned) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };
    const fail = (error: unknown) => {
      const { code, message } = error as NodeJS.ErrnoException;
      settle({ code: null, stdout, stderr: message ?? String(error), missing: code === "ENOENT" });
    };
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(command, args, {
        cwd,
        shell: viaShellOnWindows && process.platform === "win32",
        stdio: inherit ? ["ignore", "inherit", "inherit"] : ["ignore", "pipe", "pipe"],
        windowsHide: true,
      });
    } catch (error) {
      fail(error);
      return;
    }
    child.stdout?.on("data", (chunk: Buffer) => {
      stdout += chunk.toString();
    });
    child.stderr?.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    // Windows reports a cwd it can't spawn in (path too long) as ENOTCONN on the pipes, not on the child.
    child.stdout?.on("error", fail);
    child.stderr?.on("error", fail);
    child.on("error", fail);
    child.on("close", (code) => settle({ code, stdout, stderr, missing: false }));
  });
}

/**
 * Whether `command` is on PATH. Only needed on Windows, where package managers
 * run through a shell and a missing one is just "exit 1". Elsewhere spawn reports ENOENT.
 */
async function isOnPath(command: string, cwd: string): Promise<boolean> {
  if (process.platform !== "win32") return true;
  const found = await run("where.exe", [command], cwd);
  return found.code === 0;
}

/** `<pm> install` in the new project, with its progress shown to the user. */
export async function installDependencies(dir: string, packageManager: PackageManager): Promise<StepOutcome> {
  if (!(await isOnPath(packageManager, dir))) {
    return {
      status: "failed",
      detail: `${packageManager} was not found. Install it, then run \`${packageManager} install\`.`,
    };
  }
  const result = await run(packageManager, ["install"], dir, { inherit: true, viaShellOnWindows: true });
  if (result.code === 0) return { status: "done", detail: `Installed dependencies with ${packageManager}.` };
  if (result.missing)
    return {
      status: "failed",
      detail: `${packageManager} was not found. Install it, then run \`${packageManager} install\`.`,
    };
  return {
    status: "failed",
    detail: `\`${packageManager} install\` failed (exit ${result.code ?? "?"}). Fix the error above and run it again.`,
  };
}

/**
 * `git init` + one commit. Skipped inside an existing repository (the project
 * becomes part of it) and when git isn't installed. A failed commit (usually no
 * user.name/user.email) keeps the initialized repository and says how to finish.
 */
export async function initGit(dir: string): Promise<StepOutcome> {
  const inside = await run("git", ["rev-parse", "--is-inside-work-tree"], dirname(dir));
  if (inside.missing) return { status: "skipped", detail: "git was not found, so no repository was created." };
  if (inside.code === 0 && inside.stdout.trim() === "true") {
    return { status: "skipped", detail: "Already inside a git repository, so no new one was created." };
  }
  const init = await run("git", ["init", "--initial-branch=main"], dir);
  if (init.code !== 0) return { status: "failed", detail: `git init failed: ${firstLine(init.stderr)}` };
  const add = await run("git", ["add", "--all"], dir);
  if (add.code !== 0) return { status: "failed", detail: `git add failed: ${firstLine(add.stderr)}` };
  const commit = await run("git", ["commit", "--quiet", "--message", INITIAL_COMMIT], dir);
  if (commit.code !== 0) {
    return {
      status: "failed",
      detail: `Repository initialized, but the first commit failed: ${firstLine(commit.stderr)}. Set git user.name and user.email, then commit.`,
    };
  }
  return { status: "done", detail: `Initialized a git repository with "${INITIAL_COMMIT}".` };
}

function firstLine(text: string): string {
  return text.trim().split(/\r?\n/)[0] ?? "unknown error";
}
