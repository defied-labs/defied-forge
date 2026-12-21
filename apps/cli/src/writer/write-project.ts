import { randomBytes } from "node:crypto";
import { readdirSync, rmdirSync, rmSync } from "node:fs";
import { lstat, mkdir, readdir, rename, rm, rmdir, writeFile } from "node:fs/promises";
import { basename, dirname, join, parse } from "node:path";
import { assertNoCaseCollisions, assertSafePath, type VirtualTree } from "@defied-forge/generator";
import type { Result } from "@defied-forge/stack-config";

/**
 * Writes `tree` to `target` all-or-nothing: files go to a hidden sibling folder
 * first, which is renamed into place only once complete. A crash or error never
 * leaves a half-written project, and `target` is touched only if it is missing
 * or a real, empty directory (never a symlink or junction). `privateFiles` (the local
 * .env: secrets) are created readable by their owner only (0600; POSIX modes, Windows ignores them).
 */
export async function writeProject(
  target: string,
  tree: VirtualTree,
  options: Readonly<{ privateFiles?: ReadonlySet<string> }> = {},
): Promise<Result<void>> {
  const name = basename(target);
  const unusable = nameProblem(target);
  if (unusable) return { ok: false, errors: [unusable] };
  try {
    for (const path of tree.keys()) assertSafePath(path);
    assertNoCaseCollisions(tree.keys());
  } catch (error) {
    return { ok: false, errors: [(error as Error).message] };
  }

  let claim: Claim;
  try {
    const claimed = await claimTarget(target, name);
    if (!claimed.ok) return claimed;
    claim = claimed.value;
  } catch (error) {
    return { ok: false, errors: [describeFsError(error, name)] };
  }

  const staging = join(dirname(target), `.${name}.forge-${randomBytes(4).toString("hex")}`);
  const active = { staging, target, createdByUs: claim.createdByUs };
  ACTIVE.add(active);
  try {
    await mkdir(staging);
    for (const [path, contents] of tree) {
      const file = join(staging, ...path.split("/"));
      await mkdir(dirname(file), { recursive: true });
      // The mode applies when the file is created ("wx": always), so the secret is never readable by others.
      await writeFile(file, contents, { flag: "wx", mode: options.privateFiles?.has(path) ? 0o600 : 0o666 });
    }
    await rmdir(target);
    await renameWithRetry(staging, target);
    written = true;
    return { ok: true, value: undefined };
  } catch (error) {
    await rm(staging, { recursive: true, force: true }).catch(() => undefined);
    // Leave the folder the way we found it: an empty dir the user made stays; one we made goes.
    if (!claim.createdByUs) await mkdir(target).catch(() => undefined);
    else await rmdir(target).catch(() => undefined);
    return { ok: false, errors: [describeFsError(error, name)] };
  } finally {
    ACTIVE.delete(active);
  }
}

let written = false;
/** Whether this process has put a project in place: after that, a cancel no longer means "nothing was written". */
export const hasWritten = () => written;

type ActiveWrite = Readonly<{ staging: string; target: string; createdByUs: boolean }>;
const ACTIVE = new Set<ActiveWrite>();

/**
 * Synchronous cleanup for Ctrl+C or a fatal error mid-write: removes staging
 * folders and any empty target this process created. Never touches a non-empty
 * target, so a finished project or the user's files are always kept.
 */
export function abortActiveWrites(): void {
  for (const { staging, target, createdByUs } of ACTIVE) {
    rmSync(staging, { recursive: true, force: true });
    try {
      if (createdByUs && readdirSync(target).length === 0) rmdirSync(target);
    } catch {
      // Already gone or renamed into place: nothing to undo.
    }
  }
  ACTIVE.clear();
}

type Claim = Readonly<{ createdByUs: boolean }>;

/**
 * A fresh mkdir (atomic: nothing can sneak in between check and write), or an
 * existing *real* empty directory. Symlinks and junctions are refused because
 * writing through them escapes cwd/<name>.
 */
function nameProblem(target: string): string | undefined {
  const name = basename(target);
  if (parse(target).root === target || name === "")
    return "Choose a folder to create the project in, not a drive or filesystem root.";
  try {
    // The folder name follows the same rules as every generated path: no trailing dot or space,
    // no device names, nothing Windows tools can't open even though Node can create it.
    assertSafePath(name);
  } catch {
    return `"${name}" can't be used as a folder name on every OS. Choose another name.`;
  }
  return undefined;
}

/** Why something that already exists at `target` can't hold the project (an empty real directory can). */
async function occupiedProblem(target: string, name: string): Promise<string | undefined> {
  const stats = await lstat(target);
  if (stats.isSymbolicLink()) return `"${name}" is a symbolic link or junction. Choose another name.`;
  if (!stats.isDirectory()) return `"${name}" already exists and is not a directory. Choose another name.`;
  if ((await readdir(target)).length > 0)
    return `Directory "${name}" already exists and is not empty. Choose another name.`;
  return undefined;
}

/**
 * Why a project can't be created at `target`, without touching the disk: asked as soon as the name is
 * known, so the wizard doesn't end on it. `writeProject` checks again when it claims the folder.
 */
export async function targetProblem(target: string): Promise<string | undefined> {
  const name = basename(target);
  try {
    return nameProblem(target) ?? (await occupiedProblem(target, name));
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT" ? undefined : describeFsError(error, name);
  }
}

async function claimTarget(target: string, name: string): Promise<Result<Claim>> {
  try {
    await mkdir(target);
    return { ok: true, value: { createdByUs: true } };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  }
  const occupied = await occupiedProblem(target, name);
  return occupied ? { ok: false, errors: [occupied] } : { ok: true, value: { createdByUs: false } };
}

/** Windows antivirus and indexers briefly lock fresh folders: retry the final rename a few times. */
async function renameWithRetry(from: string, to: string, attempts = 6): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      await rename(from, to);
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (attempt >= attempts || !["EPERM", "EBUSY", "EACCES"].includes(code ?? "")) throw error;
      await new Promise((resolve) => setTimeout(resolve, 50 * attempt));
    }
  }
}

/** User-facing message for a filesystem failure: the error code, never a stack or absolute path. */
export function describeFsError(error: unknown, name: string): string {
  const code = (error as NodeJS.ErrnoException | undefined)?.code;
  switch (code) {
    case "EACCES":
    case "EPERM":
      return `Permission denied while creating "${name}".`;
    case "ENOSPC":
      return `No space left on device while creating "${name}".`;
    case "EEXIST":
    case "ENOTEMPTY":
      return `"${name}" changed while it was being created. Try again.`;
    default:
      return `Could not create "${name}" (${code ?? "unknown error"}).`;
  }
}
