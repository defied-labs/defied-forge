import { type ChildProcess, spawn } from "node:child_process";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const BIN = fileURLToPath(new URL("../dist/index.js", import.meta.url));
const PRELOAD = pathToFileURL(fileURLToPath(new URL("./pause-write.mjs", import.meta.url))).href;

export type PausedCreate = Readonly<{
  child: ChildProcess;
  /** The hidden folder the project is being written to: a few files in, not renamed yet. */
  staging: string;
  /** Resolves when the CLI ends, with everything it printed. */
  exited: Promise<{ code: number | null; signal: NodeJS.Signals | null; output: string }>;
}>;

/**
 * The built CLI (`forge create <name> --yes ...args` in `cwd`), paused for 3 s after it has written a few files: for
 * tests that interrupt it mid-write. Then it goes on: check the folders after `exited`, not right after the signal, so
 * a handler that cleans up without exiting is caught. No write is in flight during the pause.
 * On Windows `child.kill("SIGINT")` ends the process without running its handlers: signal tests are for Linux and macOS.
 */
export async function pausedCreate(cwd: string, name: string, ...args: readonly string[]): Promise<PausedCreate> {
  const child = spawn(process.execPath, ["--import", PRELOAD, BIN, "create", name, "--yes", ...args], {
    cwd,
    stdio: ["ignore", "pipe", "pipe", "ipc"],
  });
  let output = "";
  for (const stream of [child.stdout, child.stderr]) {
    stream?.on("data", (chunk: Buffer) => {
      output += chunk.toString();
    });
  }
  const exited = new Promise<{ code: number | null; signal: NodeJS.Signals | null; output: string }>((resolve) => {
    child.once("close", (code, signal) => resolve({ code, signal, output }));
  });
  await Promise.race([
    new Promise((resolve) => child.once("message", resolve)),
    exited.then(({ code }) => {
      throw new Error(`forge create ended (${code}) before it was paused:\n${output}`);
    }),
  ]);
  const folder = readdirSync(cwd).find((entry) => entry.startsWith(`.${name}.forge-`));
  if (!folder) throw new Error(`no staging folder in ${cwd}:\n${output}`);
  return { child, staging: join(cwd, folder), exited };
}
