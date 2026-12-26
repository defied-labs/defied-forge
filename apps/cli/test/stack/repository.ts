import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { VERSIONS } from "@defied-forge/templates";
import { expect, it } from "vitest";
import {
  app,
  config,
  env,
  exec,
  hasAuth,
  MINIMUM_RELEASE_AGE,
  MINUTES,
  pm,
  root,
  run,
  runScript,
  webDir,
} from "./stack.js";

/** The generated repository on its own: lockfile, commit, lint, types, tests, the CI workflow's commands. */
export function repositoryTests(): void {
  // P1 decision, 23/12: CI installs third-party code with this repo's 7-day floor, as the repo's own installs do.
  // Red team, 23/12: `pnpm config get` showed the settings while pnpm ignored them, so this resolves for real.
  // electron-to-chromium publishes almost daily: what pnpm picks must be older than the floor. Prism (excluded) resolves
  // at the version versions.ts pins, however young.
  it.runIf(config.packageManager === "pnpm")(
    "pnpm resolves no version younger than this repo's minimumReleaseAge, except our own scope",
    () => {
      const lab = join(root, "release-age");
      mkdirSync(lab);
      writeFileSync(join(lab, "package.json"), '{"name":"release-age","private":true}\n');
      const prism = `@defied/prism-core@${VERSIONS["@defied/prism-core"]}`;
      const added = exec(
        "pnpm",
        ["add", "electron-to-chromium", prism, "--lockfile-only", "--ignore-scripts"],
        {},
        lab,
      );
      expect(added.code, added.output).toBe(0);
      const lock = readFileSync(join(lab, "pnpm-lock.yaml"), "utf8");
      expect(lock).toContain(`'${prism}':`);
      const version = /^ {2}electron-to-chromium@([\d.]+):$/m.exec(lock)?.[1] ?? "";
      // stdout only: npm's warnings go to stderr.
      const times = spawnSync("npm", ["view", "electron-to-chromium", "time", "--json"], {
        cwd: lab,
        encoding: "utf8",
        env: env(),
        shell: process.platform === "win32",
      });
      expect(times.status, times.stderr).toBe(0);
      const published = Date.parse((JSON.parse(times.stdout) as Record<string, string>)[version] ?? "");
      expect(Date.now() - published, `electron-to-chromium@${version}`).toBeGreaterThanOrEqual(
        MINIMUM_RELEASE_AGE * 60_000,
      );
    },
    5 * MINUTES,
  );

  // hasAuth gates the auth checks: it must say what was generated, not just what the CLI resolved.
  it("hasAuth matches the project on disk (src/lib/auth.ts)", () => {
    expect(existsSync(join(app, webDir, "src", "lib", "auth.ts"))).toBe(hasAuth);
  });

  it.runIf(run.git)(
    "first commit has the lockfile (and .env.example), never a .env or a local database, at any depth",
    () => {
      const files = spawnSync("git", ["ls-files"], { cwd: app, encoding: "utf8", env: env() }).stdout.split("\n");
      expect(files).toContain(pm.lockfile);
      // One .env.example at the root in every layout: Turborepo apps load the root .env.
      if (existsSync(join(app, ".env.example"))) expect(files).toContain(".env.example");
      expect(files.filter((file) => /(^|\/)\.env$|(^|\/)local\.db/.test(file))).toEqual([]);
    },
  );

  it.runIf(config.lint !== "none")(
    "lint passes",
    () => {
      const result = runScript("lint");
      expect(result.code, result.output).toBe(0);
    },
    10 * MINUTES,
  );

  // A Tailwind v4 stylesheet is the first thing people customise; generated folders (coverage, reports) and whatever
  // else the user adds to .gitignore must not fail lint. Anchored to the web app's folder: in a Turborepo ESLint runs
  // in apps/web and must resolve the root .gitignore from the root (gitignoreResolution).
  it.runIf(config.lint !== "none")(
    "lint reads Tailwind v4 at-rules and skips what .gitignore lists",
    () => {
      const gitignore = join(app, ".gitignore");
      const original = readFileSync(gitignore, "utf8");
      const ignored = join(app, webDir, "forge-lint-probe");
      const stylesheet = join(app, webDir, "src", "app", "forge-probe.css");
      try {
        writeFileSync(gitignore, `${original}\n/${webDir ? `${webDir}/` : ""}forge-lint-probe/\n`);
        mkdirSync(ignored, { recursive: true });
        // Fails every linter and formatter (a parse error), unless it is skipped.
        writeFileSync(join(ignored, "broken.ts"), "this is not ( valid code\n");
        writeFileSync(
          stylesheet,
          "@theme {\n  --color-forge-probe: #5ad1a1;\n}\n\n.forge-probe {\n  @apply px-2 text-forge-probe;\n}\n",
        );
        const result = runScript("lint");
        expect(result.code, result.output).toBe(0);
        // Only the ignore rule keeps the broken file out: without it, lint fails on that file.
        writeFileSync(gitignore, original);
        const unignored = runScript("lint");
        expect(unignored.code, "lint passed on a broken file .gitignore no longer lists").not.toBe(0);
        expect(unignored.output).toMatch(/forge-lint-probe[\\/]broken\.ts/);
      } finally {
        writeFileSync(gitignore, original);
        rmSync(ignored, { recursive: true, force: true });
        rmSync(stylesheet, { force: true });
      }
    },
    10 * MINUTES,
  );

  it(
    "check-types passes",
    () => {
      const result = runScript("check-types");
      expect(result.code, result.output).toBe(0);
    },
    10 * MINUTES,
  );

  it.runIf(config.addons.includes("vitest"))(
    "tests pass",
    () => {
      const result = runScript("test");
      expect(result.code, result.output).toBe(0);
    },
    10 * MINUTES,
  );

  it.runIf(config.addons.includes("github-actions") && run.git)(
    "the CI workflow's own commands pass in a fresh clone, without .env or secrets (as on GitHub)",
    () => {
      // A clone has exactly what was committed: no node_modules, .next or .env. A .gitignore that dropped a source file fails here.
      const clone = join(root, "ci-clone");
      const cloned = spawnSync("git", ["clone", "--quiet", app, clone], { encoding: "utf8", env: env() });
      expect(cloned.status, cloned.stderr).toBe(0);
      expect(existsSync(join(clone, ".env"))).toBe(false);
      const workflow = readFileSync(join(clone, ".github/workflows/ci.yml"), "utf8");
      const commands = [...workflow.matchAll(/^\s+run: (.+)$/gm)].map((match) => match[1] ?? "");
      // install, type check, build + lint and test when present: a block-scalar `run: |` would break this parser.
      expect(commands).toHaveLength(3 + (config.lint === "none" ? 0 : 1) + (config.addons.includes("vitest") ? 1 : 0));
      for (const command of commands) {
        const result = spawnSync("bash", ["-c", command], {
          cwd: clone,
          encoding: "utf8",
          env: env({ CI: "true" }),
          timeout: 10 * MINUTES,
        });
        expect(result.status, `${command}\n${result.stdout}\n${result.stderr}`).toBe(0);
        expect(`${result.stdout}${result.stderr}`, command).not.toContain("BetterAuthError");
      }
    },
    15 * MINUTES,
  );
}
