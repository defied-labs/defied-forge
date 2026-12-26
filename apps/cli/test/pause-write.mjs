// Preloaded into the built CLI by paused-create.ts: the fourth file written to a staging folder waits 3 s, then the
// CLI goes on. A handler that cleans up but doesn't exit is seen writing the project after all.
import fs from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";

const FILES_FIRST = 3;
const PAUSE_MS = 3_000;
const { writeFile } = fs;
let written = 0;

fs.writeFile = async (file, ...rest) => {
  if (!/[\\/]\.[^\\/]+\.forge-[0-9a-f]{8}[\\/]/.test(String(file))) return writeFile(file, ...rest);
  written += 1;
  if (written === FILES_FIRST + 1) {
    const paused = new Promise((resolve) => setTimeout(resolve, PAUSE_MS));
    process.send?.("paused");
    await paused;
  }
  return writeFile(file, ...rest);
};
syncBuiltinESMExports();
