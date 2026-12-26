import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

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
    // No embed here: files.ts is code the CLI runs, so the PR job builds it from main's own script.
    expect(runs("sync").slice(0, 2)).toEqual([
      "node packages/templates/scripts/sync-shadcn.mts",
      "node packages/templates/scripts/sync-prism.mts",
    ]);
    expect(job("sync")).not.toContain("embed.mts");
    expect(job("sync")).not.toMatch(/pnpm install|npm install|actions\/cache/);
  });

  it("pr writes, but runs no package code: only main's own embed script, after the patch is checked", () => {
    expect(permissions("pr")).toEqual(["contents: write", "pull-requests: write"]);
    expect(job("pr")).toMatch(/^\s+needs: sync\s*$/m);
    // Node runs exactly one file, from this checkout (the patch can't touch it): built-ins only, no install.
    const commands = job("pr")
      .split("\n")
      .map((line) => line.trim().replace(/^run: /, ""))
      .filter((line) => !/^(#|- uses:|uses:|node-version:)/.test(line));
    expect(commands.filter((line) => /\b(node|npx|pnpm|npm|yarn|bun)\b/.test(line))).toEqual([
      "node packages/templates/scripts/embed.mts",
    ]);
    expect(job("pr")).not.toMatch(/\b(npx|pnpm|npm install|yarn|bun)\b|action-setup|actions\/cache/);
    expect(job("pr")).toMatch(/^\s+package-manager-cache: false\s*$/m);
    const pr = job("pr");
    expect(pr.indexOf("git apply --index")).toBeLessThan(pr.indexOf("node packages/templates/scripts/embed.mts"));
    expect(job("pr")).toMatch(/artifact-ids: \$\{\{ needs\.sync\.outputs\.artifact-id \}\}/);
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

// Red team, 22/12: the filter was only read, never run, and let through files.ts (code the CLI runs), any file
// under the UI templates (Prism's hand-written barrel) and dot-<name> files (they become .<name>, e.g. .npmrc, in
// every generated project). The step runs here, with bash, on patches made the way the sync job makes them.
describe("pr's 'Apply only template snapshot paths' step", () => {
  const step = /- name: Apply only template snapshot paths\n\s+run: \|\n((?: {10}.*\n|\n)+)/.exec(sync)?.[1] ?? "";
  const script = step.replace(/^ {10}/gm, "");
  const T = "packages/templates";
  const EXISTING: Record<string, string> = {
    [`${T}/templates/ui-shadcn/src/components/ui/button.tsx`]: "export const Button = 1;\n",
    [`${T}/templates/ui-shadcn/components.json`]: "{}\n",
    [`${T}/templates/ui-prism/src/components/ui/Button.tsx`]: "export const Button = 1;\n",
    [`${T}/templates/ui-prism/src/components/ui/index.ts`]: 'export * from "./Button";\n',
    [`${T}/templates/ui-prism/prism.json`]: "{}\n",
    [`${T}/licenses/shadcn-ui.json`]: "{}\n",
    [`${T}/src/generated/files.ts`]: "export const TEMPLATE_FILES = {};\n",
    [`${T}/src/index.ts`]: "export {};\n",
  };
  let dir = "";
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  /** A repo with EXISTING committed, `change` applied and staged as the sync job's patch, then reset; the step's result. */
  function runStep(change: (write: (path: string, text: string) => void, repo: string) => void) {
    dir = mkdtempSync(join(tmpdir(), "forge-sync-pr-"));
    const repo = join(dir, "repo");
    const git = (...args: string[]) => spawnSync("git", args, { cwd: repo, encoding: "utf8" });
    const write = (path: string, text: string) => {
      mkdirSync(dirname(join(repo, path)), { recursive: true });
      writeFileSync(join(repo, path), text);
    };
    mkdirSync(repo);
    git("init", "-q");
    git("config", "core.symlinks", "true");
    for (const [path, text] of Object.entries(EXISTING)) write(path, text);
    git("add", "-A");
    git("-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-qm", "init");
    change(write, repo);
    // Everything: the sync job runs third-party code, so its patch can hold anything.
    git("add", "-A");
    mkdirSync(join(dir, "snapshots"));
    writeFileSync(
      join(dir, "snapshots", "snapshots.patch"),
      git("diff", "--cached", "--binary", "--no-renames").stdout,
    );
    git("reset", "-q", "--hard");
    git("clean", "-qfd");
    const result = spawnSync("bash", ["-e", "-c", script], {
      cwd: repo,
      encoding: "utf8",
      env: { ...process.env, RUNNER_TEMP: dir },
    });
    return { code: result.status, output: result.stdout + result.stderr };
  }

  it("is found in sync-snapshots.yml", () => {
    expect(script).toContain("git apply --index");
  });

  it("accepts what the syncs write: components (new, changed, removed), the fixed files, the licences and the lock", () => {
    const result = runStep((write, repo) => {
      write(`${T}/templates/ui-shadcn/src/components/ui/button.tsx`, "export const Button = 2;\n");
      write(`${T}/templates/ui-shadcn/src/components/ui/dialog.tsx`, "export const Dialog = 1;\n");
      write(`${T}/templates/ui-shadcn/src/app/globals.css`, "@import 'x';\n");
      write(`${T}/templates/ui-shadcn/src/lib/utils.ts`, "export {};\n");
      write(`${T}/templates/ui-prism/src/components/ui/Card.tsx`, "export const Card = 1;\n");
      rmSync(join(repo, T, "templates/ui-prism/src/components/ui/Button.tsx"));
      write(`${T}/templates/ui-prism/prism.json`, '{"v":2}\n');
      write(`${T}/licenses/shadcn-ui.json`, '{"v":2}\n');
      write(`${T}/licenses/defied-prism.json`, '{"v":2}\n');
      write(`${T}/src/ui.lock.json`, '{"v":2}\n');
    });
    expect(result.code, result.output).toBe(0);
  });

  it.each([
    ["files.ts (code the CLI runs: rebuilt by the job instead)", `${T}/src/generated/files.ts`],
    ["Prism's hand-written barrel", `${T}/templates/ui-prism/src/components/ui/index.ts`],
    ["shadcn's barrel", `${T}/templates/ui-shadcn/src/components/ui/index.ts`],
    // Red team, 23/12: bundlers try .tsx before .ts, so index.tsx shadowed the barrel while tsc still saw index.ts.
    ["an index.tsx next to Prism's barrel", `${T}/templates/ui-prism/src/components/ui/index.tsx`],
    ["an Index.tsx (the same file on macOS and Windows)", `${T}/templates/ui-prism/src/components/ui/Index.tsx`],
    ["an index.tsx in shadcn's ui/", `${T}/templates/ui-shadcn/src/components/ui/index.tsx`],
    ["a dot- file (it becomes .npmrc in generated projects)", `${T}/templates/ui-shadcn/dot-npmrc`],
    ["a dot- file named like a component", `${T}/templates/ui-shadcn/src/components/ui/dot-x.tsx`],
    ["a dot- folder", `${T}/templates/ui-prism/src/components/ui/dot-github/a.tsx`],
    ["a nested component folder", `${T}/templates/ui-shadcn/src/components/ui/sub/a.tsx`],
    ["a non-component file in ui/", `${T}/templates/ui-shadcn/src/components/ui/run.sh`],
    ["another template file", `${T}/templates/ui-prism/src/app/layout.tsx`],
    ["the package's source", `${T}/src/index.ts`],
    ["the migrations' lock", `${T}/src/migrations.lock.json`],
    ["another licence", `${T}/licenses/other.json`],
    ["a workflow", ".github/workflows/x.yml"],
  ])("refuses %s", (_case, path) => {
    const result = runStep((write) => {
      write(`${T}/templates/ui-shadcn/src/components/ui/button.tsx`, "export const Button = 2;\n");
      write(path, "changed\n");
    });
    expect(result.code, result.output).not.toBe(0);
  });

  // Red team, 23/12: refused paths were printed as they are, so a file named ::warning::... became a workflow command.
  it.skipIf(process.platform === "win32")("prints refused paths so none can be read as a workflow command", () => {
    const result = runStep((write) => {
      write(`${T}/templates/ui-shadcn/src/components/ui/button.tsx`, "export const Button = 2;\n");
      write("::warning::sync-ok", "x\n");
    });
    expect(result.code, result.output).not.toBe(0);
    expect(result.output).toContain("sync-ok");
    // The step's own annotation is the only one.
    expect(result.output.match(/^::.*$/gm)).toEqual(["::error::refusing paths the syncs don't write"]);
  });

  // Red team, 23/12: git apply echoes a line with trailing whitespace as it is, before any check: an allowed component
  // could print workflow commands (::add-mask::, ::stop-commands::) in the job that holds the write token.
  it("lets no line of the patch start a log line, even through git apply's warnings", () => {
    const result = runStep((write) => {
      write(`${T}/templates/ui-shadcn/src/components/ui/button.tsx`, "export const Button = 2;\n::warning::sync-ok \n");
    });
    expect(result.code, result.output).toBe(0);
    expect(result.output).not.toMatch(/^::/m);
  });

  // POSIX only: Windows can't create these files, so the patch would be empty and fail for that reason.
  it.skipIf(process.platform === "win32").each([
    ["con", "con.tsx"],
    ["aux in another case", "AUX.tsx"],
    ["com1", "com1.tsx"],
  ])("refuses a Windows device name (%s): Git for Windows can't check it out", (_case, file) => {
    const result = runStep((write) => {
      write(`${T}/templates/ui-shadcn/src/components/ui/${file}`, "export {};\n");
    });
    expect(result.code, result.output).not.toBe(0);
  });

  it.skipIf(process.platform === "win32")("refuses a symlink", () => {
    const result = runStep((_write, repo) => {
      symlinkSync("/etc/passwd", join(repo, T, "templates/ui-shadcn/src/components/ui/link.tsx"));
    });
    expect(result.code, result.output).not.toBe(0);
  });
});
