import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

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
 * Every workflow of this repository. A tag can be moved to other code; a commit can't. The version comment is what
 * Dependabot updates and what a reviewer reads. Test-authenticator, 22/12: only 2 actions were checked.
 * A dependency cache is restored before anything is verified and written by jobs that run third-party code (the
 * matrix installs generated projects): no workflow uses one.
 */
describe("GitHub workflows", () => {
  const dir = join(ROOT, ".github", "workflows");
  const workflows = readdirSync(dir)
    .filter((file) => /\.ya?ml$/.test(file))
    .map((file) => [file, readFileSync(join(dir, file), "utf8")] as const);

  it("are found", () => {
    expect(workflows.map(([file]) => file)).toEqual(
      expect.arrayContaining(["ci.yml", "matrix.yml", "release.yml", "sync-snapshots.yml"]),
    );
  });

  it.each(workflows)("%s pins every action to a commit, with its version as a comment", (_file, text) => {
    const uses = [...text.matchAll(/^\s*(?:- )?uses: (.*)$/gm)].map((match) => match[1] ?? "");
    expect(uses.length).toBeGreaterThan(0);
    for (const line of uses) expect(line).toMatch(/^[\w.-]+\/[\w./-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+$/);
  });

  it.each(workflows)("%s restores no dependency cache", (_file, text) => {
    expect(text).not.toMatch(/^\s+cache: /m);
    expect(text).not.toMatch(/actions\/cache[@/]/);
    const setupNodes = text.split("actions/setup-node@").length - 1;
    expect(text.match(/^\s+package-manager-cache: false\s*$/gm) ?? []).toHaveLength(setupNodes);
    // Red team, 23/12: setup-bun caches (and then runs) its own binary unless told not to.
    const setupBuns = text.split("oven-sh/setup-bun@").length - 1;
    expect(text.match(/^\s+no-cache: true\s*$/gm) ?? []).toHaveLength(setupBuns);
  });

  // Red team, 23/12: checkout leaves the job's token in .git/config for every later step, installs of generated
  // projects included. Only jobs that push (contents: write) keep it.
  it.each(workflows)("%s: checkouts keep no credentials outside jobs that push", (_file, text) => {
    const body = text.slice(text.indexOf("\njobs:\n"));
    const jobs = body.split(/^ {2}[\w-]+:\s*(?:#.*)?$/m).slice(1);
    expect(jobs.length).toBeGreaterThan(0);
    for (const job of jobs.filter((job) => !/^\s+contents: write\s*$/m.test(job))) {
      const checkouts = job.split("actions/checkout@").length - 1;
      expect(job.match(/^\s+persist-credentials: false\s*$/gm) ?? []).toHaveLength(checkouts);
    }
  });
});
