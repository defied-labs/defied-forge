import { type ChildProcess, execFileSync } from "node:child_process";
import { accessSync, constants, readdirSync, readFileSync, readlinkSync, statSync } from "node:fs";
import { posix, win32 } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

/**
 * Finding and spawning external commands (git, the package manager) without the
 * current folder. Windows looks for a bare command name in the folder it runs in
 * before PATH (unless NoDefaultCurrentDirectoryInExePath is set in the *parent's*
 * environment), so a git.exe committed to a cloned repository would run as git.
 * Every command is therefore resolved to an absolute path from PATH alone, and
 * that path is what gets spawned.
 */

type Env = Readonly<Record<string, string | undefined>>;

export type Platform = NodeJS.Platform;

/** Windows extensions we can start: executables directly, batch shims through cmd.exe. */
const WINDOWS_RUNNABLE = new Set([".com", ".exe", ".bat", ".cmd"]);
const WINDOWS_DEFAULT_PATHEXT = ".COM;.EXE;.BAT;.CMD";

/** Arguments passed through cmd.exe must need no quoting: cmd re-parses them. */
const CMD_SAFE_ARGUMENT = /^[\w@=:./-]+$/;
/** A shim path is quoted for cmd.exe, which still expands % and treats " as a delimiter. */
const CMD_UNSAFE_PATH = /["%\r\n]/;

/** Reads an environment variable the way the platform does (case-insensitive keys on Windows). */
export function envValue(env: Env, key: string, platform: Platform = process.platform): string | undefined {
  if (platform !== "win32") return env[key];
  const wanted = key.toLowerCase();
  const match = Object.keys(env).find((name) => name.toLowerCase() === wanted);
  return match === undefined ? undefined : env[match];
}

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

function isExecutableFile(path: string): boolean {
  if (!isFile(path)) return false;
  try {
    accessSync(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/** Whether `path` is `folder` or inside it (case-insensitively on Windows). */
function isWithin(path: string, folder: string, platform: Platform): boolean {
  const paths = platform === "win32" ? win32 : posix;
  const relative = paths.relative(paths.resolve(folder), paths.resolve(path));
  return relative === "" || (!relative.startsWith("..") && !paths.isAbsolute(relative));
}

/**
 * Whether `entry` is inside a node_modules folder that sits in an `untrusted` folder or
 * one of its parents: npx, pnpm dlx and bunx prepend <cwd>/node_modules/.bin and every
 * parent's, which a cloned repository (or whoever owns a parent folder) controls. A tool's
 * own install elsewhere (pnpm/action-setup's /home/runner/setup-pnpm/node_modules/.bin)
 * stays usable.
 */
function isRunFolderNodeModules(entry: string, platform: Platform, untrusted: readonly string[]): boolean {
  const paths = platform === "win32" ? win32 : posix;
  const segments = paths.resolve(entry).split(/[\\/]/);
  return segments.some((segment, index) => {
    if (segment.toLowerCase() !== "node_modules") return false;
    const owner = segments.slice(0, index).join(paths.sep) || paths.sep;
    return untrusted.some((folder) => isWithin(folder, owner, platform));
  });
}

/**
 * PATH entries a command may come from. Dropped: relative entries ("." or "bin": the
 * current folder again), node_modules folders in an `untrusted` folder or any of its
 * parents (see isRunFolderNodeModules), and anything that is, or is inside, one of the
 * `untrusted` folders.
 */
function pathDirectories(env: Env, platform: Platform, untrusted: readonly string[]): string[] {
  const paths = platform === "win32" ? win32 : posix;
  const value = envValue(env, "PATH", platform) ?? "";
  return value
    .split(platform === "win32" ? ";" : ":")
    .map((entry) => (platform === "win32" ? entry.trim().replace(/^"(.*)"$/, "$1") : entry))
    .filter((entry) => entry !== "" && paths.isAbsolute(entry))
    .filter((entry) => !isRunFolderNodeModules(entry, platform, untrusted))
    .filter((entry) => !untrusted.some((folder) => isWithin(entry, folder, platform)));
}

function windowsExtensions(env: Env): string[] {
  const pathext = envValue(env, "PATHEXT", "win32") || WINDOWS_DEFAULT_PATHEXT;
  return pathext
    .split(";")
    .map((extension) => extension.trim().toLowerCase())
    .filter((extension) => WINDOWS_RUNNABLE.has(extension));
}

/**
 * The absolute path `name` runs as, searched in trusted PATH entries only (see
 * pathDirectories: never the current folder, the run folder's node_modules/.bin or an
 * `untrusted` folder), or undefined when it isn't installed. On Windows, PATHEXT order inside
 * each directory, limited to .com/.exe/.bat/.cmd.
 */
export function resolveCommand(
  name: string,
  env: Env = process.env,
  platform: Platform = process.platform,
  untrusted: readonly string[] = [],
) {
  if (name === "" || /[\\/]/.test(name)) throw new Error(`Expected a bare command name, got "${name}".`);
  const directories = pathDirectories(env, platform, untrusted);
  if (platform !== "win32") {
    return directories.map((dir) => posix.join(dir, name)).find(isExecutableFile);
  }
  const extensions = windowsExtensions(env);
  for (const dir of directories) {
    for (const extension of extensions) {
      const candidate = win32.join(dir, `${name}${extension}`);
      if (isFile(candidate)) return candidate;
    }
  }
  return undefined;
}

export type SpawnPlan = Readonly<{
  file: string;
  args: readonly string[];
  /** cmd.exe gets its command line as written (quoted here), not re-quoted by Node. */
  windowsVerbatimArguments: boolean;
}>;

function system32(env: Env, file: string): string {
  return win32.join(envValue(env, "SystemRoot", "win32") || "C:\\Windows", "System32", file);
}

/**
 * How to start an already-resolved command. Windows batch shims (pnpm.cmd, npm.cmd...)
 * can only run inside cmd.exe, which is itself started by absolute path; the shim's
 * path is quoted and its arguments must be plain words, since cmd re-parses the line.
 */
export function spawnPlan(
  resolved: string,
  args: readonly string[],
  env: Env = process.env,
  platform: Platform = process.platform,
): SpawnPlan {
  const extension = win32.extname(resolved).toLowerCase();
  if (platform !== "win32" || (extension !== ".cmd" && extension !== ".bat")) {
    return { file: resolved, args, windowsVerbatimArguments: false };
  }
  if (CMD_UNSAFE_PATH.test(resolved)) throw new Error(`Refusing to run "${resolved}" through cmd.exe.`);
  const unsafe = args.find((arg) => !CMD_SAFE_ARGUMENT.test(arg));
  if (unsafe !== undefined) throw new Error(`Refusing to pass "${unsafe}" through cmd.exe.`);
  const line = [`"${resolved}"`, ...args].join(" ");
  return { file: system32(env, "cmd.exe"), args: ["/d", "/s", "/c", `"${line}"`], windowsVerbatimArguments: true };
}

/**
 * The child's environment: on Windows, NoDefaultCurrentDirectoryInExePath stops the
 * child (cmd.exe running a shim, git running its helpers) from looking in its own
 * current folder for the commands it starts.
 */
export function childEnv(env: Env = process.env, platform: Platform = process.platform): Record<string, string> {
  const defined = Object.fromEntries(
    Object.entries(env).filter((entry): entry is [string, string] => entry[1] !== undefined),
  );
  if (platform !== "win32") return defined;
  const others = Object.entries(defined).filter(([key]) => key.toLowerCase() !== "nodefaultcurrentdirectoryinexepath");
  return { ...Object.fromEntries(others), NoDefaultCurrentDirectoryInExePath: "1" };
}

/**
 * For commands started by bundled dependencies (Ink's terminal-size runs `tput` by bare
 * name): on Windows, stop this process's own child lookups from searching the current
 * folder. Windows reads the variable from the parent's environment at spawn time.
 */
export function disableCurrentFolderLookup(
  env: NodeJS.ProcessEnv = process.env,
  platform: Platform = process.platform,
) {
  if (platform === "win32") env.NoDefaultCurrentDirectoryInExePath = "1";
}

/** How long helpers that list or stop processes may take themselves. */
const HELPER_TIMEOUT_MS = 5_000;

type ProcessRow = Readonly<{ pid: number; parent: number }>;

/** The pids below `pid`, parents before children. */
export function descendantPids(pid: number, processes: readonly ProcessRow[]): number[] {
  return processes
    .filter((row) => row.parent === pid && row.pid !== pid)
    .flatMap((row) => [row.pid, ...descendantPids(row.pid, processes)]);
}

/** Rows of `ps -A -o pid=,ppid=`. */
export function parsePs(output: string): ProcessRow[] {
  return output
    .split("\n")
    .map((line) => /^\s*(\d+)\s+(\d+)\s*$/.exec(line))
    .flatMap((match) => (match ? [{ pid: Number(match[1]), parent: Number(match[2]) }] : []));
}

/** The parent pid in /proc/<pid>/stat: "pid (name) state ppid ...", where the name may hold spaces and parentheses. */
export function parentFromStat(stat: string): number {
  return Number(
    stat
      .slice(stat.lastIndexOf(")") + 1)
      .trim()
      .split(" ")[1],
  );
}

function linuxProcesses(): ProcessRow[] {
  // A sandbox can show another pid namespace's /proc, whose numbers aren't the ones process.kill takes.
  if (readlinkSync("/proc/self") !== String(process.pid)) return [];
  return readdirSync("/proc")
    .filter((name) => /^\d+$/.test(name))
    .flatMap((name) => {
      try {
        return [{ pid: Number(name), parent: parentFromStat(readFileSync(`/proc/${name}/stat`, "utf8")) }];
      } catch {
        return []; // Exited since the folder was listed.
      }
    });
}

/** Linux reads /proc: slim images have no ps. macOS always has one. */
function listProcesses(untrusted: readonly string[]): ProcessRow[] {
  try {
    if (process.platform === "linux") return linuxProcesses();
    const ps = resolveCommand("ps", process.env, process.platform, untrusted);
    if (ps === undefined) return [];
    const output = execFileSync(ps, ["-A", "-o", "pid=,ppid="], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: HELPER_TIMEOUT_MS,
    });
    return parsePs(output);
  } catch {
    return []; // Then only the child itself is stopped.
  }
}

/** Sends `name` (0 only checks); false when the process is gone. */
function signal(pid: number, name: NodeJS.Signals | 0): boolean {
  try {
    return process.kill(pid, name);
  } catch {
    return false;
  }
}

/**
 * Stops `child` (which must not have exited: its pid could be another process's by then)
 * and every process it started: killing only the child would leave a package manager
 * behind its cmd.exe shim, or a hook behind git, running and holding the terminal.
 * Windows has no signals, so taskkill ends the tree; elsewhere SIGTERM comes first (git
 * removes its lock files), then SIGKILL for what is still there after `graceMs`.
 * Known gap on Windows: Git Bash starts a script's programs through a helper that exits,
 * so taskkill can't reach what a git hook runs through another shell script (npx, pnpm).
 */
export async function stopTree(child: ChildProcess, untrusted: readonly string[], graceMs = 2_000): Promise<void> {
  const { pid } = child;
  if (pid === undefined) return;
  if (process.platform === "win32") {
    try {
      execFileSync(system32(process.env, "taskkill.exe"), ["/pid", String(pid), "/t", "/f"], {
        stdio: "ignore",
        timeout: HELPER_TIMEOUT_MS,
        windowsHide: true,
      });
    } catch {
      child.kill(); // Already gone, or taskkill refused: at least the child.
    }
    return;
  }
  let alive = [pid, ...descendantPids(pid, listProcesses(untrusted))];
  for (const each of alive) signal(each, "SIGTERM");
  const deadline = Date.now() + graceMs;
  while (alive.length > 0 && Date.now() < deadline) {
    await sleep(50);
    alive = alive.filter((each) => signal(each, 0)); // Gone for good: its pid may become another process's.
  }
  if (alive.length === 0) return;
  // Listed again: a shell that traps SIGTERM goes on to its next command.
  const processes = listProcesses(untrusted);
  const rest = new Set(alive.flatMap((each) => [each, ...descendantPids(each, processes)]));
  for (const each of rest) signal(each, "SIGKILL");
}
