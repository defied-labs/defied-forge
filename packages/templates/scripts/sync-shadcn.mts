/**
 * Refreshes the shadcn/ui snapshot in templates/ui-shadcn from the pinned shadcn CLI:
 *   pnpm --filter @defied-forge/templates sync:shadcn
 *
 * Runs at template-build time, never inside `forge create`: generation stays offline and deterministic. Commit the
 * result and src/ui.lock.json (its hash: the templates test fails on a component edited by hand). Refuses when the CLI
 * adds a dependency versions.ts doesn't pin. sync-snapshots.yml runs this weekly and opens a PR on drift.
 */
import { cpSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { SHADCN_FILES, shadcnSnapshot } from "../src/shadcn-sync.ts";
import { LICENSES_DIR, licenseJson } from "../src/sync-tools.ts";
import { writeUiLock } from "../src/ui-lock.ts";
import { VERSIONS } from "../src/versions.ts";

const target = fileURLToPath(new URL("../templates/ui-shadcn", import.meta.url));
const snapshot = shadcnSnapshot();
try {
  const unpinned = snapshot.dependencies.filter((name) => !(name in VERSIONS));
  if (unpinned.length > 0) throw new Error(`Pin these in src/versions.ts first: ${unpinned.join(", ")}`);
  // Replaced wholesale: the folder holds only CLI output (hand-written files belong to the ui-shadcn module).
  rmSync(join(target, "src/components/ui"), { recursive: true, force: true });
  mkdirSync(join(target, "src/components/ui"), { recursive: true });
  for (const file of snapshot.components) {
    cpSync(join(snapshot.dir, "src/components/ui", file), join(target, "src/components/ui", file));
  }
  for (const file of SHADCN_FILES) {
    mkdirSync(dirname(join(target, file)), { recursive: true });
    cpSync(join(snapshot.dir, file), join(target, file));
  }
  writeFileSync(join(LICENSES_DIR, "shadcn-ui.json"), licenseJson(snapshot.license));
  writeUiLock("shadcn");
  console.log(`Synced ${snapshot.components.length} components from shadcn@${snapshot.version}`);
} finally {
  rmSync(snapshot.dir, { recursive: true, force: true });
}
