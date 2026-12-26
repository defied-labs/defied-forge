import { createHash } from "node:crypto";

/**
 * SHA-256 of a set of files (`/`-separated paths to contents), in path order, with their lengths so bytes can't move
 * between files. CRLF counts as LF: a Windows checkout has the same hash.
 */
export function filesHash(files: Readonly<Record<string, string>>): string {
  const hash = createHash("sha256");
  for (const path of Object.keys(files).sort()) {
    const text = (files[path] ?? "").replaceAll("\r\n", "\n");
    hash.update(`${JSON.stringify(path)} ${Buffer.byteLength(text)}\n${text}`);
  }
  return hash.digest("hex");
}
