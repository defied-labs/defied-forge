import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULTS } from "@defied-forge/stack-config";
import { generateProject } from "../../src/index.ts";

/** Where the harness's project is written (gitignored): vitest.config.ts maps the project's `@/` to its src/. */
export const HARNESS_ROOT = fileURLToPath(new URL("../../tmp/auth-harness/", import.meta.url));

/** Vitest's globalSetup: a SQLite project with Better Auth, as the CLI generates it. */
export default function writeProject(): void {
  // A template file deleted or renamed since the last run must not stay importable.
  rmSync(HARNESS_ROOT, { recursive: true, force: true });
  const { tree } = generateProject({ ...DEFAULTS, addons: [], name: "harness", database: "sqlite-drizzle" });
  for (const [path, content] of tree) {
    if (!/^(src\/(lib|db|components\/auth|app\/api\/auth|instrumentation\.ts)|drizzle\/)/.test(path)) continue;
    const file = join(HARNESS_ROOT, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
  }
}
