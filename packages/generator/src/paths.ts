import { GeneratorError } from "./types";

/** Windows device names are reserved with or without an extension, in any folder. */
const WINDOWS_DEVICE = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i;

/**
 * Throws unless `path` is a safe relative POSIX path: no absolute or drive paths,
 * no `.`/`..` segments, no backslashes, nothing Windows can't create.
 */
export function assertSafePath(path: string): void {
  const fail = (reason: string) => {
    throw new GeneratorError(`Unsafe path "${path}": ${reason}`);
  };
  if (path === "") fail("empty");
  if (path.includes("\\")) fail("use forward slashes");
  if (path.startsWith("/") || /^[a-zA-Z]:/.test(path)) fail("must be relative");
  if (path.includes("\0")) fail("contains a NUL byte");
  for (const segment of path.split("/")) {
    if (segment === "" || segment === "." || segment === "..") fail("empty, '.' or '..' segment");
    if (/[<>:"|?*]/.test(segment)) fail("character not allowed on Windows");
    if (/[. ]$/.test(segment)) fail("segment ends with '.' or space (Windows strips it)");
    if (WINDOWS_DEVICE.test(segment)) fail("reserved device name on Windows");
  }
}

/** Throws if two paths differ only by case: they would overwrite each other on Windows and macOS. */
export function assertNoCaseCollisions(paths: Iterable<string>): void {
  const seen = new Map<string, string>();
  for (const path of paths) {
    const key = path.toLowerCase();
    const other = seen.get(key);
    if (other !== undefined && other !== path) throw new GeneratorError(`"${path}" and "${other}" differ only by case`);
    seen.set(key, path);
  }
}
