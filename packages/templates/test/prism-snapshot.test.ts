import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { prismSnapshot } from "../src/prism-sync";
import { LICENSES_DIR, licenseJson } from "../src/sync-tools";

// Needs the network (installs the pinned prism-cli). Opt-in: FORGE_NETWORK_TESTS=1 (and FORGE_SYNC_LOCAL=1 outside GitHub Actions).
// .github/workflows/sync-snapshots.yml runs the sync weekly and opens a PR when the output changed.
describe.runIf(process.env.FORGE_NETWORK_TESTS === "1")("Prism snapshot", () => {
  it("templates/ui-prism matches what the pinned prism-cli generates (run `pnpm --filter @defied-forge/templates sync:prism`)", () => {
    const base = fileURLToPath(new URL("../templates/ui-prism", import.meta.url));
    const snapshot = prismSnapshot();
    try {
      const read = (path: string) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");
      expect(snapshot.components.length).toBeGreaterThan(0);
      for (const file of snapshot.components) {
        expect(read(join(base, "src/components/ui", file)), file).toBe(
          read(join(snapshot.dir, "src/components/ui", file)),
        );
      }
      expect(read(join(base, "prism.json"))).toBe(read(join(snapshot.dir, "prism.json")));
      // THIRD_PARTY_LICENSES.md's notice for the embedded components.
      expect(read(join(LICENSES_DIR, "defied-prism.json"))).toBe(licenseJson(snapshot.license));
    } finally {
      rmSync(snapshot.dir, { recursive: true, force: true });
    }
  }, 180_000);
});
