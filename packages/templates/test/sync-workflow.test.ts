import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * The shadcn/Prism snapshots are refreshed on a schedule (.github/workflows/sync-snapshots.yml), not on every PR: the
 * hosted shadcn registry can change what the same CLI version writes. The job that runs the CLIs (third-party code)
 * can't write anything; the job that can open a PR runs no package code and applies only template paths.
 */
const workflows = fileURLToPath(new URL("../../../.github/workflows/", import.meta.url));
const ci = readFileSync(`${workflows}ci.yml`, "utf8");
const sync = readFileSync(`${workflows}sync-snapshots.yml`, "utf8");

/** A workflow's jobs by id: each job's lines, from its `  <id>:` line to the next job. */
function jobs(text: string): Map<string, string> {
  const body = text.slice(text.indexOf("\njobs:\n") + "\njobs:\n".length);
  const parts = body.split(/^ {2}([\w-]+):\s*(?:#.*)?$/m).slice(1);
  return new Map(
    Array.from({ length: parts.length / 2 }, (_, index) => [parts[index * 2] ?? "", parts[index * 2 + 1] ?? ""]),
  );
}

const all = jobs(sync);
const job = (id: string) => all.get(id) ?? "";
const runs = (id: string) =>
  [...job(id).matchAll(/^\s+(?:- )?run: (.+)$/gm)].map((match) => (match[1] ?? "").replace(/\s+#.*$/, "").trim());
const permissions = (id: string) =>
  [
    ...(/^ {4}permissions:\n((?: {6}[\w-]+: [\w-]+.*\n)+)/m.exec(job(id))?.[1] ?? "").matchAll(
      /^ {6}([\w-]+): ([\w-]+)/gm,
    ),
  ]
    .map((match) => `${match[1]}: ${match[2]}`)
    .sort();

// Red team, 21/12: third-party code in any job can reach ACTIONS_RUNTIME_TOKEN and write a cache on main's scope;
// ci.yml restoring it would run that code in every PR's checks. The CI that gates merges restores no cache.
describe("ci.yml", () => {
  it("restores no dependency cache", () => {
    expect(ci).not.toMatch(/^\s+cache:/m);
    expect(ci).not.toMatch(/actions\/cache[@/]/);
    const setupNodes = ci.split("actions/setup-node@").length - 1;
    expect(setupNodes).toBeGreaterThan(0);
    expect(ci.match(/^\s+package-manager-cache: false\s*$/gm) ?? []).toHaveLength(setupNodes);
  });
});

describe("sync-snapshots.yml", () => {
  it("no longer runs the network snapshot tests on PRs", () => {
    expect(ci).not.toMatch(/FORGE_NETWORK_TESTS/);
  });

  it("runs on a schedule and by hand only", () => {
    const on = /^on:\n((?: {2}.*\n)+)/m.exec(sync)?.[1] ?? "";
    expect(on).toMatch(/^ {2}schedule:/m);
    expect(on).toMatch(/^ {2}workflow_dispatch:/m);
    expect(on).not.toMatch(/pull_request|push:/);
    expect(sync).toMatch(/^permissions:\n {2}contents: read\n/m);
    expect([...all.keys()]).toEqual(["sync", "pr"]);
  });

  it("sync runs the CLIs read-only, with nothing installed from the workspace", () => {
    expect(permissions("sync")).toEqual(["contents: read"]);
    expect(job("sync")).toMatch(/^\s+persist-credentials: false\s*$/m);
    expect(job("sync")).toMatch(/^\s+package-manager-cache: false\s*$/m);
    expect(runs("sync").slice(0, 3)).toEqual([
      "node packages/templates/scripts/sync-shadcn.mts",
      "node packages/templates/scripts/sync-prism.mts",
      "node packages/templates/scripts/embed.mts",
    ]);
    expect(job("sync")).not.toMatch(/pnpm install|npm install|actions\/cache/);
  });

  it("pr writes, but runs no package code and only applies template paths", () => {
    expect(permissions("pr")).toEqual(["contents: write", "pull-requests: write"]);
    expect(job("pr")).toMatch(/^\s+needs: sync\s*$/m);
    expect(job("pr")).not.toMatch(/\b(node|npx|pnpm|npm|yarn|bun)\b|setup-node|action-setup/);
    expect(job("pr")).toMatch(/artifact-ids: \$\{\{ needs\.sync\.outputs\.artifact-id \}\}/);
    expect(job("pr")).toContain(
      "^packages/templates/(templates/ui-shadcn/|templates/ui-prism/|licenses/(shadcn-ui|defied-prism)\\.json$|src/generated/files\\.ts$)",
    );
    // Symlinks or mode changes could point a template at anything on the runner.
    expect(job("pr")).toMatch(/mode 120000|--summary/);
    // An open PR only: `gh pr view <branch>` also finds a merged one, and drift would go unreported.
    expect(job("pr")).toContain("gh pr list --head sync/template-snapshots --state open");
    expect(job("pr")).not.toMatch(/gh pr view/);
  });

  it("pins every action by commit", () => {
    const uses = [...sync.matchAll(/uses: (\S+)@(\S+)/g)];
    expect(uses.length).toBeGreaterThan(0);
    for (const [, , ref] of uses) expect(ref).toMatch(/^[0-9a-f]{40}$/);
  });
});
