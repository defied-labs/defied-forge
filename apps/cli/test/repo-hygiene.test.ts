import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { workflowProblems } from "./workflow-rules.js";

/**
 * plan/ is private and the repository is public. On 20/12 it turned out plan/ had been published (tag 0.1.0, PR refs):
 * `.gitignore` ended without a newline, so the next appended pattern fused into `plan.release` and matched nothing.
 * These run in every `pnpm test` (CI's ci job included), on the index, so a staged ignored file fails before a commit.
 */
const ROOT = join(import.meta.dirname, "..", "..", "..");
const gitignore = readFileSync(join(ROOT, ".gitignore"), "utf8");
const lines = gitignore.split("\n").map((line) => line.trim());

describe.runIf(existsSync(join(ROOT, ".git")))("repository hygiene", () => {
  it("tracks (or stages) no file .gitignore ignores", () => {
    const result = spawnSync("git", ["ls-files", "--cached", "--ignored", "--exclude-standard"], {
      cwd: ROOT,
      encoding: "utf8",
    });
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout.split("\n").filter(Boolean)).toEqual([]);
  });
});

describe(".gitignore", () => {
  it("ends with a newline, so an appended pattern can't fuse with the last one", () => {
    expect(gitignore.endsWith("\n")).toBe(true);
  });

  it.each(["plan/", ".release/", ".env", ".env*.local"])("ignores %s on a line of its own", (pattern) => {
    expect(lines).toContain(pattern);
  });
});

// Red team, 21/12: a hijacked package is usually caught and unpublished within days. pnpm resolves nothing published
// in the last 7 days and refuses a version that lost the trust evidence (trusted publishing, provenance) earlier ones had.
describe("install policy", () => {
  const workspace = readFileSync(join(ROOT, "pnpm-workspace.yaml"), "utf8");
  it("resolves only versions at least 7 days old", () => {
    expect(workspace).toMatch(/^minimumReleaseAge: 10080$/m);
  });
  it("refuses a version whose trust evidence went down", () => {
    expect(workspace).toMatch(/^trustPolicy: no-downgrade$/m);
  });
});

/**
 * Every workflow of this repository follows the rules in workflow-rules.ts: actions pinned to commits with their
 * version as a comment, no dependency cache, no checkout credentials outside jobs that push, no action without a rule.
 */
describe("GitHub workflows", () => {
  const dir = join(ROOT, ".github", "workflows");
  const workflows = readdirSync(dir).filter((file) => /\.ya?ml$/.test(file));

  it("are found", () => {
    expect(workflows).toEqual(expect.arrayContaining(["ci.yml", "matrix.yml", "release.yml", "sync-snapshots.yml"]));
  });

  it.each(workflows)("%s follows the rules", (file) => {
    expect(workflowProblems(readFileSync(join(dir, file), "utf8"))).toEqual([]);
  });
});
