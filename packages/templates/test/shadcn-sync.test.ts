import { describe, expect, it } from "vitest";
import { scratchPackageJson, unpinnedSpecs } from "../src/shadcn-sync";
import { NPM_VERSION } from "../src/versions";

/**
 * Red team, 23/12: shadcn picks the package manager it installs with by walking up from the scratch project (lockfiles,
 * then package.json's packageManager field). The scratch project sits in the OS temp folder, so a pnpm-lock.yaml or
 * bun.lock in one of its parents made it run pnpm or bun, which ignore npm_config_before (the 7-day floor).
 */
describe("the shadcn scratch project", () => {
  it("names npm as its package manager, so the search stops there", () => {
    expect(scratchPackageJson().packageManager).toBe(`npm@${NPM_VERSION}`);
  });

  it("has only exact versions itself", () => {
    expect(unpinnedSpecs(scratchPackageJson())).toEqual([]);
  });
});

// Red team, 23/12: a registry item can list a URL, git or file dependency; npm's `before` only applies to registry
// versions, and versions.ts pins names, not where they came from.
describe("unpinnedSpecs", () => {
  it("accepts registry versions and ranges", () => {
    expect(unpinnedSpecs({ dependencies: { a: "1.2.3", b: "^1.2.3", c: "~0.4.0-beta.1" } })).toEqual([]);
  });

  it.each([
    ["a tarball URL", "https://example.invalid/a.tgz"],
    ["a git URL", "git+https://github.com/x/y.git"],
    ["a GitHub shorthand", "x/y"],
    ["a file path", "file:../a"],
    ["an alias", "npm:other@1.0.0"],
    ["a tag", "latest"],
    ["a wildcard", "*"],
  ])("refuses %s", (_case, spec) => {
    expect(unpinnedSpecs({ devDependencies: { ok: "1.0.0", bad: spec } })).toEqual([`bad@${spec}`]);
  });
});
