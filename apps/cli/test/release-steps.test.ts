import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parse } from "yaml";
import { bash } from "./bash.js";

/** release.yml's steps, run with bash on real git repositories: only the registry, GitHub and the clock are stand-ins. */
const ROOT = join(import.meta.dirname, "..", "..", "..");
type Step = { name?: string; run?: string; env?: Record<string, string> };
type Workflow = { jobs: Record<string, { steps: Step[] }> };
const workflow = parse(readFileSync(join(ROOT, ".github", "workflows", "release.yml"), "utf8")) as Workflow;

const findStep = (job: string, name: string) => workflow.jobs[job]?.steps.find((step) => step.name === name);

function stepScript(job: string, name: string): string {
  const script = findStep(job, name)?.run;
  if (!script) throw new Error(`release.yml has no step "${name}" in ${job}`);
  return script;
}

let dir = "";
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "forge-release-step-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const git = (cwd: string, ...args: string[]) => {
  const result = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", ...args], {
    cwd,
    encoding: "utf8",
  });
  if (result.status !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr}`);
  return result.stdout.trim();
};

function write(repo: string, path: string, text: string): void {
  mkdirSync(dirname(join(repo, path)), { recursive: true });
  writeFileSync(join(repo, path), text);
}

/**
 * The log lines GitHub's runner would run as commands: `::name::` at the start of a line (spaces aside), `##[name]`
 * anywhere in one. A lone carriage return ends a line too.
 */
const commandsIn = (output: string) =>
  output.split(/\r\n|\n|\r/).filter((line) => /^\s*::/.test(line) || line.includes("##["));

describe("version-pr: Apply only the version bump", () => {
  const PACKAGE = '{\n  "name": "@defied/forge-cli",\n  "version": "0.3.0",\n  "bin": "x"\n}\n';

  /** `change` edits the files `version` hands over; `stage` what is staged after them; `patch` rewrites the diff. */
  function runStep(
    change: (repo: string) => void,
    {
      stage = () => {},
      patch,
      prelude = "",
    }: { stage?: typeof change; patch?: (diff: string) => string; prelude?: string } = {},
  ) {
    const repo = join(dir, "repo");
    write(repo, "apps/cli/package.json", PACKAGE);
    write(repo, ".changeset/fix.md", "---\n---\n\nFix.\n");
    write(repo, ".changeset/other.md", "---\n---\n\nOther.\n");
    git(repo, "init", "-q");
    git(repo, "config", "core.autocrlf", "false");
    git(repo, "add", ".");
    git(repo, "commit", "-qm", "init");
    rmSync(join(repo, ".changeset", "fix.md"));
    write(repo, "apps/cli/package.json", PACKAGE.replace("0.3.0", "0.4.0"));
    change(repo);
    git(repo, "add", "-A");
    stage(repo);
    mkdirSync(join(dir, "version"));
    const diff = spawnSync("git", ["diff", "--cached", "--binary", "--no-renames"], {
      cwd: repo,
      encoding: "utf8",
    }).stdout;
    writeFileSync(join(dir, "version", "version.patch"), patch ? patch(diff) : diff);
    git(repo, "reset", "-q", "--hard");
    const result = spawnSync(bash(), ["-e", "-c", prelude + stepScript("version-pr", "Apply only the version bump")], {
      cwd: repo,
      encoding: "utf8",
      env: { ...process.env, RUNNER_TEMP: dir },
    });
    return { code: result.status, output: result.stdout + result.stderr };
  }

  // git apply warns about trailing spaces by echoing the line, in the job that holds the write token.
  it("prints a CHANGELOG line with trailing spaces so that it can't be a workflow command", () => {
    const lines = [
      "::warning::one ",
      "text ##[warning]two ##[warning]2 ",
      "text\r::warning::three ",
      "####[warning]four ",
    ];
    const result = runStep((repo) => write(repo, "apps/cli/CHANGELOG.md", `# CLI\n${lines.join("\n")}\n`));
    expect(result.code, result.output).toBe(0);
    expect(result.output).toMatch(/one[\s\S]*two[\s\S]*three[\s\S]*four/);
    expect(commandsIn(result.output)).toEqual([]);
  });

  it.each([
    ["a path outside the bump", "##[warning]x.txt", "::error::refusing paths outside the version bump"],
    ["an added changeset", ".changeset/##[warning]x.md", "::error::refusing paths outside the version bump"],
  ])("prints %s so that it can't be a workflow command", (_case, path, error) => {
    const result = runStep((repo) => write(repo, path, "x\n"));
    expect(result.code, result.output).toBe(1);
    expect(result.output).toContain("[warning]x");
    expect(commandsIn(result.output)).toEqual([error]);
  });

  it.each([
    ["added", ".changeset/new.md"],
    ["edited", ".changeset/other.md"],
  ])("refuses a changeset that is %s", (_case, path) => {
    const result = runStep((repo) => write(repo, path, "x\n"));
    expect(result.code, result.output).toBe(1);
    expect(commandsIn(result.output)).toEqual(["::error::refusing a changeset that is added or edited"]);
  });

  it.each([
    ["at an allowed path", "apps/cli/CHANGELOG.md"],
    ["named like a workflow command", "##[warning]x ##[warning]y"],
  ])("refuses a symlink %s", (_case, path) => {
    const stage = (repo: string) => {
      const target = git(repo, "hash-object", "-w", ".changeset/other.md");
      git(repo, "update-index", "--add", "--cacheinfo", `120000,${target},${path}`);
    };
    const result = runStep(() => {}, { stage });
    expect(result.code, result.output).toBe(1);
    expect(commandsIn(result.output)).toEqual(["::error::refusing a symlink, submodule or mode change"]);
  });

  // Red team, 28/12: git repeats a .gitattributes' bad names at the start of a line, on stderr, in every later command.
  it("prints a planted .gitattributes so that it can't be a workflow command", () => {
    const lines = ["* ::warning::one", "* ::stop-commands::two", "* ##[error]three", ""].join("\n");
    const result = runStep((repo) => write(repo, ".changeset/.gitattributes", lines));
    expect(result.code, result.output).toBe(1);
    expect(commandsIn(result.output)).toEqual(["::error::refusing paths outside the version bump"]);
  });

  // Red team, 28/12: with a submodule and a .gitmodules it can't read, git printed an error and no paths, and no paths
  // looked like nothing to refuse.
  it("refuses a patch that keeps git from listing its paths", () => {
    const commit = "1111111111111111111111111111111111111111";
    const result = runStep(
      (repo) => {
        write(repo, ".gitmodules", "[a]\n");
        write(repo, "scripts/other.mjs", "x\n");
      },
      {
        stage: (repo) => git(repo, "update-index", "--add", "--cacheinfo", `160000,${commit},sub`),
        patch: (diff) => diff.replace("+[a]", "+[broken"),
      },
    );
    expect(result.code, result.output).toBe(1);
    expect(commandsIn(result.output)).toEqual(["::error::refusing a symlink, submodule or mode change"]);
  });

  it("refuses a patch when git can't say what it changes", () => {
    const prelude = 'git() { if [ "$1" = diff ]; then echo "##[error]one" >&2; return 128; fi; command git "$@"; }\n';
    const result = runStep(() => {}, { prelude });
    expect(result.code, result.output).toBe(1);
    expect(commandsIn(result.output)).toEqual(["::error::can't read what the patch changes"]);
  });

  it("prints why a patch doesn't apply so that it can't be a workflow command", () => {
    const name = "##[warning]x ##[warning]y";
    const patch = `diff --git a/${name} b/${name}\n--- a/${name}\n+++ b/${name}\n@@ -1 +1 @@\n-one\n+two\n`;
    const result = runStep(() => {}, { patch: () => patch });
    expect(result.code, result.output).toBe(1);
    expect(result.output).toMatch(/\[warning\]x.*\[warning\]y/);
    expect(commandsIn(result.output)).toEqual(["::error::the patch doesn't apply"]);
  });
});

// jq is on GitHub's runners (both Linux and Windows), not on every Windows PC.
const hasJq = spawnSync(bash(), ["-c", "command -v jq"]).status === 0;
if (!hasJq && process.env.CI) throw new Error("jq is missing: the tag step's tests can't be skipped in CI");

describe.skipIf(!hasJq)("tag: Tag the published version", () => {
  const TAG = "@defied/forge-cli@0.4.0";
  const OTHER = "1111111111111111111111111111111111111111";
  const PROVENANCE = "https://slsa.dev/provenance/v1";
  const attestations = JSON.stringify({
    attestations: [
      { predicateType: "https://github.com/npm/attestation/tree/main/specs/publish/v0.1", bundle: { id: "publish" } },
      { predicateType: PROVENANCE, bundle: { id: "provenance" } },
    ],
  });

  type Options = {
    /** What `npm view` prints for gitHead, per attempt (the last one repeats); null = E404. */
    npm: (sha: string) => (string | null)[];
    /** The attestations npm serves, per attempt; null = 404. */
    served?: (string | null)[];
    /** What `gh attestation verify` prints when it refuses. */
    refuses?: string;
    /** `npm pack` fails, printing this. */
    packFails?: string;
    /** Before the step runs. */
    before?: (repo: string, sha: string) => void;
    releaseExists?: boolean;
  };

  const URL = "https://registry.npmjs.org/-/npm/v1/attestations/@defied%2fforge-cli@0.4.0";
  const SIGNER = "https://github.com/defied-labs/defied-forge/.github/workflows/release.yml@refs/heads/main";

  function runStep({ npm, served = [attestations], refuses, packFails, before, releaseExists = false }: Options) {
    const repo = join(dir, "repo");
    const origin = join(dir, "origin.git");
    const fake = join(dir, "fake");
    write(repo, "apps/cli/package.json", '{\n  "version": "0.4.0"\n}\n');
    write(repo, "apps/cli/CHANGELOG.md", "# CLI\n\n## 0.4.0\n\n- New.\n\n## 0.3.0\n\n- Old.\n");
    git(repo, "init", "-q");
    git(repo, "add", ".");
    git(repo, "commit", "-qm", "init");
    git(dir, "init", "-q", "--bare", origin);
    git(repo, "remote", "add", "origin", origin);
    const sha = git(repo, "rev-parse", "HEAD");
    before?.(repo, sha);
    // One answer per attempt, in files: 1, 2, 3... A missing file is a failed request, the last answer repeats.
    const answers = (name: string, list: (string | null)[]) => {
      mkdirSync(join(fake, name), { recursive: true });
      for (const [index, answer] of list.entries())
        if (answer !== null) writeFileSync(join(fake, name, String(index + 1)), answer);
      writeFileSync(join(fake, name, "count"), String(list.length));
      writeFileSync(join(fake, name, "calls"), "0");
    };
    answers("npm", npm(sha));
    answers("curl", served);
    if (refuses !== undefined) writeFileSync(join(fake, "refuses"), refuses);
    if (packFails !== undefined) writeFileSync(join(fake, "pack-fails"), packFails);
    if (releaseExists) writeFileSync(join(fake, "release"), "");
    // Each stand-in answers one exact call; any other is logged as unexpected, which every test refuses.
    const work = `${dir.replaceAll("\\", "/")}/published`;
    const stand = `
      fake=../fake
      answer() {
        local calls=$(($(cat "$fake/$1/calls") + 1)) count=$(cat "$fake/$1/count")
        echo "$calls" > "$fake/$1/calls"
        [ "$calls" -le "$count" ] || calls=$count
        cat "$fake/$1/$calls" 2> /dev/null
      }
      sleep() { echo "sleep $1" >> "$fake/log"; }
      unexpected() { echo "unexpected: $*" >> "$fake/log"; return 9; }
      npm() {
        case "$*" in
          "view ${TAG} gitHead") answer npm || { echo "npm error code E404 ##[warning]from-npm" >&2; return 1; } ;;
          "pack ${TAG} --ignore-scripts --pack-destination ${work}")
            if [ -f "$fake/pack-fails" ]; then cat "$fake/pack-fails" >&2; return 1; fi
            echo tarball > "${work}/defied-forge-cli-0.4.0.tgz" ;;
          *) unexpected npm "$@" ;;
        esac
      }
      curl() {
        case "$*" in
          "-fsS --max-time 30 ${URL}") answer curl ;;
          *) unexpected curl "$@" ;;
        esac
      }
      gh() {
        case "$*" in
          "attestation verify ${work}/defied-forge-cli-0.4.0.tgz --bundle ${work}/provenance.jsonl --digest-alg sha512 --repo defied-labs/defied-forge --deny-self-hosted-runners --source-digest $(cat "$fake/npm/$(cat "$fake/npm/count")") --cert-identity ${SIGNER}")
            [ -f "${work}/defied-forge-cli-0.4.0.tgz" ] || unexpected "no tarball"
            echo "verified $(cat "${work}/provenance.jsonl")" >> "$fake/log"
            if [ -f "$fake/refuses" ]; then cat "$fake/refuses" >&2; return 1; fi ;;
          "release view ${TAG}") [ -f "$fake/release" ] ;;
          "release create ${TAG} --title ${TAG} --notes-file "*" --verify-tag") echo "released: $(cat "$7")" >> "$fake/log" ;;
          *) unexpected gh "$@" ;;
        esac
      }
    `;
    const result = spawnSync(bash(), ["-e", "-c", stand + stepScript("tag", "Tag the published version")], {
      cwd: repo,
      encoding: "utf8",
      env: {
        ...process.env,
        RUNNER_TEMP: dir.replaceAll("\\", "/"),
        GITHUB_SHA: sha,
        GITHUB_REPOSITORY: "defied-labs/defied-forge",
        GH_TOKEN: "none",
      },
    });
    const log = existsSync(join(fake, "log")) ? readFileSync(join(fake, "log"), "utf8") : "";
    expect(log).not.toContain("unexpected");
    return {
      sha,
      code: result.status,
      output: result.stdout + result.stderr,
      log,
      tags: git(repo, "ls-remote", "--tags", "origin"),
    };
  }

  it("tags and releases the commit npm published, once its signed provenance is checked", () => {
    const { sha, code, output, log, tags } = runStep({ npm: (commit) => [`${commit}\n`] });
    expect(code, output).toBe(0);
    expect(tags).toBe(`${sha}\trefs/tags/${TAG}`);
    // Only the provenance bundle, not npm's own publish attestation; only this version's notes.
    expect(log).toBe('verified {"id":"provenance"}\nreleased: \n- New.\n');
  });

  it("gives gh the job's token", () => {
    expect(findStep("tag", "Tag the published version")?.env?.GH_TOKEN).toMatch(/^\$\{\{ github\.token \}\}$/);
  });

  it("prints why npm's tarball can't be downloaded so that it can't be a workflow command", () => {
    const packFails = "##[warning]one ##[warning]two\n::warning::three\n";
    const { code, output, tags } = runStep({ npm: (sha) => [sha], packFails });
    expect(code, output).toBe(1);
    expect(output).toMatch(/one[\s\S]*two[\s\S]*three/);
    expect(commandsIn(output)).toEqual([expect.stringMatching(/^::error::/)]);
    expect(tags).toBe("");
  });

  // 0.1.5, 0.1.6 and 0.1.7 were never tagged: npm didn't show the version yet, which counted as "nothing to tag".
  it("waits for npm to show the version and its attestations", () => {
    const { code, output, log, tags } = runStep({
      npm: (commit) => [null, null, commit],
      served: [null, '{"attestations":[]}', attestations],
    });
    expect(code, output).toBe(0);
    expect(log.match(/^sleep/gm)).toHaveLength(4);
    expect(tags).toContain(TAG);
  });

  it.each([
    ["the version", { npm: () => [null] }],
    ["the version's commit", { npm: () => ["\n"] }],
    ["its attestations", { npm: (commit: string) => [commit], served: [null] }],
    ["a provenance attestation", { npm: (commit: string) => [commit], served: ['{"attestations":[]}'] }],
  ])(
    "fails, visibly, when npm never shows %s",
    (_case, options) => {
      const { code, output, log, tags } = runStep(options);
      expect(code, output).toBe(1);
      expect(commandsIn(output)).toEqual([expect.stringMatching(/^::error::/)]);
      // The 10 minutes the step's comment promises.
      const waited = [...log.matchAll(/^sleep (\d+)$/gm)].reduce((total, match) => total + Number(match[1]), 0);
      expect(waited).toBeGreaterThanOrEqual(540);
      expect(waited).toBeLessThanOrEqual(660);
      expect(tags).toBe("");
      // 40 rounds of a few processes each: 26 s on Windows.
    },
    90_000,
  );

  it("tags nothing when npm published the version from another commit, whose provenance it checks too", () => {
    const { code, output, log, tags } = runStep({ npm: () => [OTHER] });
    expect(code, output).toBe(0);
    expect(log).toBe('verified {"id":"provenance"}\n');
    expect(tags).toBe("");
  });

  it.each([
    ["this commit", (sha: string) => [sha]],
    ["another commit", () => [OTHER]],
  ])("fails when a version said to come from %s has no valid provenance", (_case, npm) => {
    const refuses = "##[warning]one ##[warning]1\n::warning::two\nx\r::warning::three\n";
    const { code, output, tags } = runStep({ npm, refuses });
    expect(code, output).toBe(1);
    expect(output).toMatch(/one[\s\S]*two[\s\S]*three/);
    expect(commandsIn(output)).toEqual([expect.stringMatching(/^::error::.*release\.yml/)]);
    expect(tags).toBe("");
  });

  it("refuses a gitHead that isn't a commit, without printing it as a workflow command", () => {
    const { code, output, tags } = runStep({ npm: () => ["##[warning]x\n::warning::y\n"] });
    expect(code, output).toBe(1);
    expect(commandsIn(output)).toEqual([expect.stringMatching(/^::error::/)]);
    expect(tags).toBe("");
  });

  it("finishes a first try that pushed the tag and stopped before the release", () => {
    const before = (repo: string, sha: string) => {
      git(repo, "tag", TAG, sha);
      git(repo, "push", "-q", "origin", `refs/tags/${TAG}`);
      git(repo, "tag", "-d", TAG);
    };
    const first = runStep({ npm: (sha) => [sha], before });
    expect(first.code, first.output).toBe(0);
    expect(first.log).toContain("released: \n- New.");
  });

  // Red team, 28/12: anyone who can push a tag would have had the official release made for their commit.
  it.each(["lightweight", "annotated"])(
    "fails when the tag is on another commit (%s), and makes no release",
    (kind) => {
      const before = (repo: string, sha: string) => {
        git(repo, "commit", "-q", "--allow-empty", "-m", "other");
        git(repo, "tag", ...(kind === "annotated" ? ["-a", "-m", "x"] : []), TAG);
        // Listed after the real one, on the right commit: ls-remote matches the end of a name.
        git(repo, "push", "-q", "origin", `refs/tags/${TAG}`, `${sha}:refs/tags/z/refs/tags/${TAG}`);
        git(repo, "tag", "-d", TAG);
        git(repo, "reset", "-q", "--hard", sha);
      };
      const { code, output, log } = runStep({ npm: (sha) => [sha], before });
      expect(code, output).toBe(1);
      expect(commandsIn(output)).toEqual([expect.stringMatching(/^::error::.*another commit/)]);
      expect(log).not.toContain("released");
    },
  );

  it.each(["lightweight", "annotated"])("does nothing when the tag (%s) and the release exist", (kind) => {
    const before = (repo: string, sha: string) => {
      git(repo, "tag", ...(kind === "annotated" ? ["-a", "-m", "x"] : []), TAG, sha);
      git(repo, "push", "-q", "origin", `refs/tags/${TAG}`);
    };
    const { code, output, log } = runStep({ npm: (sha) => [sha], before, releaseExists: true });
    expect(code, output).toBe(0);
    expect(log).not.toContain("released");
  });
});
