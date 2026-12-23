import { accessSync, constants, statSync } from "node:fs";
import { posix, win32 } from "node:path";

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

function cmdExe(env: Env): string {
  const root = envValue(env, "SystemRoot", "win32") || "C:\\Windows";
  return win32.join(root, "System32", "cmd.exe");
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
  return { file: cmdExe(env), args: ["/d", "/s", "/c", `"${line}"`], windowsVerbatimArguments: true };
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
