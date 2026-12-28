import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";

/** The bash that runs a workflow's step here: on Windows Git's own, since `bash` from PowerShell or cmd is WSL's. */
export function bash(): string {
  if (process.platform !== "win32") return "bash";
  const execPath = spawnSync("git", ["--exec-path"], { encoding: "utf8" }).stdout.trim();
  const found = join(execPath, "..", "..", "..", "bin", "bash.exe");
  if (!existsSync(found)) throw new Error(`Git for Windows' bash.exe not found at ${found}`);
  return found;
}
