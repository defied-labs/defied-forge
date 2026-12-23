import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import type { PackageManager } from "@defied-forge/stack-config";
import { childEnv, resolveCommand, spawnPlan } from "../spawn.js";

export type StepOutcome = Readonly<{ status: "done" | "skipped" | "failed"; detail: string }>;

export const INITIAL_COMMIT = "Initial commit from Defied Forge";

type Spawned = Readonly<{ code: number | null; stdout: string; stderr: string; missing: boolean }>;

type RunOptions = Readonly<{
  /** Show the child's output to the user instead of capturing it. */
  inherit?: boolean;
}>;

/** Folders a cloned repository may control: commands are never taken from them, even when PATH lists them. */
function untrustedFolders(target: string): string[] {
  return [process.cwd(), target];
}

/**
 * Runs `command` resolved from PATH only (see spawn.ts: never the current folder).
 * Never rejects and never throws: every failure (missing command, a cwd Windows
 * can't spawn in such as an over-long path, broken pipes) becomes a result the
 * caller turns into a message. Settles once.
 */
function run(
  command: string,
  args: readonly string[],
  cwd: string,
  untrusted: readonly string[],
  { inherit = false }: RunOptions = {},
) {
  return new Promise<Spawned>((resolve) => {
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
      const resolved = resolveCommand(command, process.env, process.platform, untrusted);
      if (resolved === undefined) {
        settle({ code: null, stdout, stderr: `${command} was not found on PATH`, missing: true });
        return;
      }
      const plan = spawnPlan(resolved, args);
      child = spawn(plan.file, plan.args, {
        cwd,
        env: childEnv(),
        stdio: inherit ? ["ignore", "inherit", "inherit"] : ["ignore", "pipe", "pipe"],
        windowsHide: true,
        windowsVerbatimArguments: plan.windowsVerbatimArguments,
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
export async function installDependencies(dir: string, packageManager: PackageManager): Promise<StepOutcome> {
  const enclosing = enclosingWorkspaceFile(dir);
  if (enclosing !== undefined) {
    return {
      status: "skipped",
      detail: `Dependencies not installed: ${enclosing} is above the project, and ${packageManager} could make that folder the workspace root and run its scripts. Run \`${packageManager} install\` yourself once you trust it, or move the project out.`,
    };
  }
  const result = await run(packageManager, ["install"], dir, untrustedFolders(dir), { inherit: true });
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
  const untrusted = untrustedFolders(dir);
  const inside = await run("git", ["rev-parse", "--is-inside-work-tree"], dirname(dir), untrusted);
  if (inside.missing) return { status: "skipped", detail: "git was not found, so no repository was created." };
  if (inside.code === 0 && inside.stdout.trim() === "true") {
    return { status: "skipped", detail: "Already inside a git repository, so no new one was created." };
  }
  const init = await run("git", ["init", "--initial-branch=main"], dir, untrusted);
  if (init.code !== 0) return { status: "failed", detail: `git init failed: ${firstLine(init.stderr)}` };
  const add = await run("git", ["add", "--all"], dir, untrusted);
  if (add.code !== 0) return { status: "failed", detail: `git add failed: ${firstLine(add.stderr)}` };
  const commit = await run("git", ["commit", "--quiet", "--message", INITIAL_COMMIT], dir, untrusted);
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
