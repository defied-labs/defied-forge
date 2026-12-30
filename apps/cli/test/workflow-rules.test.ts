import { describe, expect, it } from "vitest";
import { workflowProblems } from "./workflow-rules.js";

const SHA = "3d3c42e5aac5ba805825da76410c181273ba90b1";
const NODE = `- uses: actions/setup-node@${SHA} # v7.2.0`;
const BUN = `- uses: oven-sh/setup-bun@${SHA} # v2.2.0`;

/** One workflow that follows every rule: a job that only reads, and one that pushes and keeps its credentials. */
const GOOD = `name: Good
on: push
permissions:
  contents: read
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      # A comment above a step.
      - name: Checkout
        uses: actions/checkout@${SHA} # v7.0.1
        with:
          # Why it is off.
          persist-credentials: false
      ${NODE}
        with:
          node-version: 22
          package-manager-cache: false
      ${BUN}
        with:
          no-cache: true
      - run: pnpm install
  push:
    runs-on: ubuntu-latest
    permissions:
      contents: write
    steps:
      - uses: actions/checkout@${SHA} # v7.0.1
      # A comment between two steps is not the action's version.
      - run: git push
`;

/** GOOD with one edit; throws when the edit matches nothing, so no case passes for the wrong reason. */
function edited(from: string, to: string): string {
  const text = GOOD.replace(from, () => to);
  if (text === GOOD) throw new Error(`the edit changes nothing: ${from}`);
  return text;
}

describe("workflowProblems", () => {
  it("accepts a workflow that follows the rules, whatever its YAML style", () => {
    expect(workflowProblems(GOOD)).toEqual([]);
    expect(workflowProblems(edited("persist-credentials: false", '"persist-credentials": "false"'))).toEqual([]);
    expect(workflowProblems(edited("persist-credentials: false", "persist-credentials: false # why"))).toEqual([]);
    expect(workflowProblems(GOOD.replaceAll("\n", "\r\n"))).toEqual([]);
  });

  it.each([
    ["a tag", `actions/checkout@v7 # v7.0.1`],
    ["a branch", `actions/checkout@main # v7.0.1`],
    ["a short commit", `actions/checkout@3d3c42e # v7.0.1`],
    ["no version comment", `actions/checkout@${SHA}`],
    ["a major-only version comment", `actions/checkout@${SHA} # v7`],
    ["a docker image", "docker://alpine:3 # v7.0.1"],
    ["a quoted tag", `"actions/checkout@v7" # v7.0.1`],
  ])("reports an action pinned to %s", (_case, uses) => {
    expect(workflowProblems(edited(`actions/checkout@${SHA} # v7.0.1`, uses))).toContainEqual(
      expect.stringMatching(/^line 11: .*commit/),
    );
  });

  it("reports a tag in a step written on one line", () => {
    expect(workflowProblems(edited("- run: pnpm install", "- { uses: actions/upload-artifact@v7 }"))).toContainEqual(
      expect.stringMatching(/commit/),
    );
  });

  it.each([
    ["is missing", ""],
    ["is true", "persist-credentials: true"],
    ["is an expression", `persist-credentials: \${{ inputs.keep }}`],
    ["is only a comment", "# persist-credentials: false"],
    ["is another step's", "fetch-depth: 1\n      - run: echo\n        env:\n          persist-credentials: false"],
  ])("reports a read-only job's checkout when persist-credentials %s", (_case, line) => {
    expect(workflowProblems(edited("persist-credentials: false", line))).toEqual([
      "build: actions/checkout needs persist-credentials: false (only a job with its own contents: write keeps it)",
    ]);
  });

  it.each([
    ["the workflow's", edited("permissions:\n  contents: read", "permissions:\n  contents: write")],
    [
      "the workflow's, over the job's contents: read, a",
      edited("permissions:\n  contents: read", "permissions:\n  contents: write").replace(
        "runs-on: ubuntu-latest",
        "runs-on: ubuntu-latest\n    permissions:\n      contents: read",
      ),
    ],
    ["a comment's", edited("runs-on: ubuntu-latest", "runs-on: ubuntu-latest\n    # contents: write")],
    ["a step's", edited("- run: pnpm install", "- run: pnpm install\n        env:\n          contents: write")],
    ["write-all, not", edited("runs-on: ubuntu-latest", "runs-on: ubuntu-latest\n    permissions: write-all")],
  ])("doesn't take %s contents: write for the job's own", (_case, text) => {
    expect(workflowProblems(text.replace("persist-credentials: false", "fetch-depth: 1"))).toContainEqual(
      expect.stringMatching(/^build: actions\/checkout needs persist-credentials: false/),
    );
  });

  // Without one, every job that doesn't set its own gets the repository's default token, which can be read-write.
  it.each([
    ["is missing", ""],
    ["is only a comment", "# permissions:\n#   contents: read\n"],
    ["is write-all", "permissions: write-all\n"],
    ["is an empty value", "permissions:\n"],
    ["grants a write", "permissions:\n  contents: read\n  packages: write\n"],
  ])("reports a workflow whose top-level permissions block %s", (_case, block) => {
    expect(workflowProblems(edited("permissions:\n  contents: read\n", block))).toEqual([
      "the workflow needs a top-level permissions block that grants no write (a job adds its own)",
    ]);
  });

  it.each(["permissions: {}\n", "permissions: read-all\n", "permissions:\n  contents: none\n"])(
    "accepts top-level %j",
    (block) => {
      expect(workflowProblems(edited("permissions:\n  contents: read\n", block))).toEqual([]);
    },
  );

  it.each([
    ["package-manager-cache: false", "", /setup-node needs package-manager-cache: false/],
    ["package-manager-cache: false", "package-manager-cache: true", /setup-node needs package-manager-cache: false/],
    ["no-cache: true", "bun-version: 1.3.14", /setup-bun needs no-cache: true/],
    ["no-cache: true", "no-cache: false", /setup-bun needs no-cache: true/],
    ["node-version: 22", "cache: pnpm", /setup-node must not set cache/],
    ["node-version: 22", "'cache': pnpm", /setup-node must not set cache/],
    ["node-version: 22", "Cache: pnpm", /setup-node must not set cache/],
  ])("reports %s replaced by '%s'", (from, to, problem) => {
    expect(workflowProblems(edited(from, to))).toEqual([expect.stringMatching(problem)]);
  });

  // The counting regexes let one step's setting stand in for another's.
  it("checks each step on its own: a setting on the wrong step doesn't count", () => {
    const swapped = edited("package-manager-cache: false", "x: 1").replace(
      "no-cache: true",
      "no-cache: true\n          package-manager-cache: false",
    );
    expect(workflowProblems(swapped)).toEqual(["build: actions/setup-node needs package-manager-cache: false"]);
  });

  it.each(["actions/cache", "actions/cache/restore", "someone/setup-go", "Actions/Setup-Node"])(
    "reports %s, an action without a rule",
    (action) => {
      const text = edited("- run: pnpm install", `- uses: ${action}@${SHA} # v5.0.0`);
      expect(workflowProblems(text)).toEqual([expect.stringContaining(`build: ${action} has no rule`)]);
    },
  );

  // Red team, 25/12: only `job.steps` was read, so steps in a `parallel:` group skipped every rule but the pin.
  it("checks steps nested in a parallel group", () => {
    const nested = (step: string) => edited("- run: pnpm install", `- parallel:\n          ${step}`);
    expect(workflowProblems(nested(NODE))).toEqual(["build: actions/setup-node needs package-manager-cache: false"]);
    expect(workflowProblems(nested(`- uses: actions/checkout@${SHA} # v7.0.1`))).toEqual([
      expect.stringMatching(/^build: actions\/checkout needs persist-credentials: false/),
    ]);
    expect(workflowProblems(nested(`- uses: actions/cache@${SHA} # v5.0.0`))).toEqual([
      expect.stringContaining("build: actions/cache has no rule"),
    ]);
  });

  it("reports inputs given as one expression: nothing in them can be checked", () => {
    const text = edited(
      "- run: pnpm install",
      `- uses: pnpm/action-setup@${SHA} # v6.1.1\n        with: \${{ matrix.setup }}`,
    );
    expect(workflowProblems(text)).toEqual(["build: pnpm/action-setup must list its inputs, not take one expression"]);
  });

  it("accepts an explicit cache: false", () => {
    const text = edited(
      "- run: pnpm install",
      `- uses: pnpm/action-setup@${SHA} # v6.1.1\n        with:\n          cache: false`,
    );
    expect(workflowProblems(text)).toEqual([]);
  });

  // YAML attaches a deeper-indented comment on the next line to the value above it.
  it("reads the version on the action's own line only", () => {
    const push = `- uses: actions/checkout@${SHA} # v7.0.1\n      # A comment between`;
    const pin = `- uses: actions/checkout@${SHA}`;
    expect(workflowProblems(edited(push, `${pin}\n          # v7.0.1\n      # Between`))).toEqual([
      expect.stringMatching(/commit/),
    ]);
    expect(workflowProblems(edited(push, `${pin} # v7.0.1\n          # It pushes.\n      # Between`))).toEqual([]);
  });

  it("reports a job that calls another workflow", () => {
    const text = `${GOOD}  call:\n    uses: someone/repo/.github/workflows/x.yml@${SHA} # v1.0.0\n`;
    expect(workflowProblems(text)).toEqual([expect.stringMatching(/^call: .* has no rule/)]);
  });

  it.each([
    [
      "a duplicate key",
      edited("persist-credentials: false", "persist-credentials: true\n          persist-credentials: false"),
    ],
    ["broken YAML", edited("jobs:", "jobs: [")],
    ["no jobs", "name: Empty\non: push\n"],
    ["an empty file", ""],
  ])("reports %s", (_case, text) => {
    expect(workflowProblems(text)).not.toEqual([]);
  });
});
