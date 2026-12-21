import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { SHADCN_FILES, shadcnSnapshot } from "../src/shadcn-sync";
import { LICENSES_DIR, licenseJson } from "../src/sync-tools";
import { VERSIONS } from "../src/versions";

// Needs the network (installs the pinned shadcn CLI and the components' dependencies). Opt-in: FORGE_NETWORK_TESTS=1 (and FORGE_SYNC_LOCAL=1 outside GitHub Actions).
// .github/workflows/sync-snapshots.yml runs the sync weekly and opens a PR when the output changed.
describe.runIf(process.env.FORGE_NETWORK_TESTS === "1")("shadcn/ui snapshot", () => {
  it("templates/ui-shadcn matches what the pinned shadcn CLI generates (run `pnpm --filter @defied-forge/templates sync:shadcn`)", () => {
    const target = fileURLToPath(new URL("../templates/ui-shadcn", import.meta.url));
    const snapshot = shadcnSnapshot();
    try {
      const read = (path: string) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");
      expect(snapshot.components.length).toBeGreaterThan(0);
      for (const file of snapshot.components) {
        expect(read(join(target, "src/components/ui", file)), file).toBe(
          read(join(snapshot.dir, "src/components/ui", file)),
        );
      }
      for (const file of SHADCN_FILES) expect(read(join(target, file)), file).toBe(read(join(snapshot.dir, file)));
      // Every package the components need is pinned, so generated projects never get a caret range.
      expect(snapshot.dependencies.filter((name) => !(name in VERSIONS))).toEqual([]);
      // THIRD_PARTY_LICENSES.md's notice for the embedded components.
      expect(read(join(LICENSES_DIR, "shadcn-ui.json"))).toBe(licenseJson(snapshot.license));
    } finally {
      rmSync(snapshot.dir, { recursive: true, force: true });
    }
  }, 300_000);
});
