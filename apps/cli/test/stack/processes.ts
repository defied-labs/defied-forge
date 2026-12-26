import { type ChildProcess, type SpawnOptions, spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { app, env, webDir } from "./stack.js";

/** next's CLI: in the app's node_modules, or hoisted to the root by npm/bun workspaces. */
export function nextBin(): string {
  const candidates = [
    join(app, webDir, "node_modules/next/dist/bin/next"),
    join(app, "node_modules/next/dist/bin/next"),
  ];
  const found = candidates.find((candidate) => existsSync(candidate));
  if (!found) throw new Error(`next is not installed in ${candidates.join(" or ")}`);
  return found;
}

// On Linux and macOS each `next` runs in its own process group (detached), so stopping it reaches the server child
// `next dev` starts too: signalling the CLI alone left that child writing to .next/dev while afterAll deleted the
// project (ENOTEMPTY, weekly 20/12). Windows uses taskkill /T instead (stopProcessTree).
const PROCESS_GROUPS = process.platform !== "win32";
const groupLeaders = new WeakSet<ChildProcess>();

/** next's CLI with these arguments, as its own process group where the OS has them. */
export function spawnNext(args: string[], options: SpawnOptions): ChildProcess {
  const child = spawn(process.execPath, [nextBin(), ...args], { ...options, detached: PROCESS_GROUPS });
  if (PROCESS_GROUPS) groupLeaders.add(child);
  return child;
}

/** Whether any process of the group led by `pid` is still alive. */
function groupAlive(pid: number): boolean {
  try {
    process.kill(-pid, 0);
    return true;
  } catch {
    return false; // ESRCH: the whole group is gone
  }
}

/** Stops the group led by `pid`: SIGTERM, then SIGKILL for whatever is still there after 10 seconds. */
async function stopGroup(pid: number): Promise<void> {
  const signal = (name: NodeJS.Signals) => {
    if (groupAlive(pid)) process.kill(-pid, name);
  };
  signal("SIGTERM");
  const deadline = Date.now() + 10_000;
  while (groupAlive(pid) && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 100));
  signal("SIGKILL");
  while (groupAlive(pid)) await new Promise((resolve) => setTimeout(resolve, 50));
}

export async function stopProcess(running: ChildProcess | undefined): Promise<void> {
  if (!running) return;
  // A process group outlives its leader: stop it even when `next` itself has already exited.
  if (groupLeaders.has(running) && running.pid !== undefined) return stopGroup(running.pid);
  // A process killed by a signal keeps exitCode null and sets signalCode: check both, or this waits forever.
  if (running.exitCode !== null || running.signalCode !== null) return;
  // Windows keeps the folder locked until the server process has fully exited.
  const exited = new Promise((resolve) => running.once("exit", resolve));
  running.kill();
  await exited;
}

/** `next dev` runs the server in a child process: on Windows kill() would orphan it (port and folder stay locked). */
export async function stopProcessTree(running: ChildProcess): Promise<void> {
  if (process.platform === "win32" && running.pid !== undefined && running.exitCode === null) {
    spawnSync("taskkill", ["/pid", String(running.pid), "/T", "/F"], { stdio: "ignore" });
  }
  await stopProcess(running);
}

export function portIsFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const probe = createServer();
    probe.once("error", () => resolve(false));
    probe.listen(port, "0.0.0.0", () => probe.close(() => resolve(true)));
  });
}

export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      probe.close(() =>
        typeof address === "object" && address ? resolve(address.port) : reject(new Error("no port")),
      );
    });
  });
}

/** A second `next start` of the built web app on `port`, with env overrides; its output is collected for messages. */
export function startNext(
  port: number,
  overrides: Record<string, string>,
): { process: ChildProcess; log: () => string } {
  const child = spawnNext(["start", "--port", String(port)], {
    cwd: join(app, webDir),
    env: env(overrides),
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  const append = (chunk: Buffer) => {
    log += chunk.toString();
  };
  child.stdout?.on("data", append);
  child.stderr?.on("data", append);
  return { process: child, log: () => log };
}

/** The process's exit code, or "running" if it is still up after `timeoutMs`. */
export function exitCode(child: ChildProcess, timeoutMs: number): Promise<number | null | "running"> {
  if (child.exitCode !== null) return Promise.resolve(child.exitCode);
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve("running"), timeoutMs);
    child.once("exit", (code) => {
      clearTimeout(timer);
      resolve(code);
    });
  });
}
