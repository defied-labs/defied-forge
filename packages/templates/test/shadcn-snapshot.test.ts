import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { SHADCN_FILES, shadcnSnapshot } from "../src/shadcn-sync";
import { VERSIONS } from "../src/versions";

// Needs the network (npx downloads the pinned shadcn CLI and installs dependencies). CI sets FORGE_NETWORK_TESTS=1.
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
    } finally {
      rmSync(snapshot.dir, { recursive: true, force: true });
    }
  }, 300_000);
});
