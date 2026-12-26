/**
 * Refreshes the Prism component snapshot in templates/ui-prism from the pinned prism-cli:
 *   pnpm --filter @defied-forge/templates sync:prism
 *
 * Runs at template-build time, never inside `forge create`: generation stays offline
 * and deterministic. Commit the result and src/ui.lock.json (its hash: the templates test
 * fails on a component edited by hand). sync-snapshots.yml runs this weekly and opens a PR on drift.
 */
import { cpSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { prismSnapshot } from "../src/prism-sync.ts";
import { LICENSES_DIR, licenseJson } from "../src/sync-tools.ts";
import { writeUiLock } from "../src/ui-lock.ts";

const base = fileURLToPath(new URL("../templates/ui-prism", import.meta.url));
const snapshot = prismSnapshot();
try {
  const target = join(base, "src/components/ui");
  // Only component files are replaced: the hand-written "use client" barrel (index.ts) stays.
  mkdirSync(target, { recursive: true });
  for (const file of snapshot.components) cpSync(join(snapshot.dir, "src/components/ui", file), join(target, file));
  cpSync(join(snapshot.dir, "prism.json"), join(base, "prism.json"));
  writeFileSync(join(LICENSES_DIR, "defied-prism.json"), licenseJson(snapshot.license));
  writeUiLock("prism");
  console.log(`Synced ${snapshot.components.length} components from @defied/prism-cli@${snapshot.version}`);
} finally {
  rmSync(snapshot.dir, { recursive: true, force: true });
}
