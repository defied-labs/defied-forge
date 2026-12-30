import { execFile, spawn, spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import {
  ADDONS,
  type Addon,
  AUTHS,
  BACKENDS,
  buildCreateCommand,
  CLI_PACKAGE,
  DATABASES,
  FLAG_BY_FIELD,
  LAYOUTS,
  LINTERS,
  PACKAGE_MANAGERS,
  type ProjectConfig,
  projectConfigSchema,
  RUN_STEPS,
  RUNNER,
  type RunOptions,
  STEPS,
  UI_LIBRARIES,
} from "@defied-forge/stack-config";
import { NPM_VERSION } from "@defied-forge/templates";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";

// Exercises the built bundle (the `test` script runs tsup first): what `npx @defied/forge-cli` actually runs.
const BIN = fileURLToPath(new URL("../dist/index.js", import.meta.url));
const MANIFEST = JSON.parse(readFileSync(fileURLToPath(new URL("../package.json", import.meta.url)), "utf8")) as {
  name: string;
  version: string;
  private?: boolean;
  license: string;
  files: string[];
  bin: Record<string, string>;
  repository: { url: string; directory: string };
  publishConfig: { access: string; provenance: boolean };
};

let cwd: string;
beforeEach(() => {
  cwd = mkdtempSync(join(tmpdir(), "defied-e2e-"));
});
afterEach(() => {
  rmSync(cwd, { recursive: true, force: true });
});

function defied(...args: string[]) {
  return defiedWithEnv({}, ...args);
}

/**
 * Hermetic git: a known identity and an empty global config, so the developer's or CI's
 * git setup (signing, hooks, missing user.name) can't change what these tests see.
 */
const GIT_HOME = mkdtempSync(join(tmpdir(), "defied-git-"));
writeFileSync(join(GIT_HOME, "gitconfig"), "");
const GIT_ENV = {
  GIT_CONFIG_GLOBAL: join(GIT_HOME, "gitconfig"),
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "Forge Test",
  GIT_AUTHOR_EMAIL: "forge-test@example.invalid",
  GIT_COMMITTER_NAME: "Forge Test",
  GIT_COMMITTER_EMAIL: "forge-test@example.invalid",
};

afterAll(() => {
  rmSync(GIT_HOME, { recursive: true, force: true });
});

function cliEnv(env: Record<string, string> = {}) {
  const { DEFIED_THEME: _ignored, ...baseEnv } = process.env;
  return { ...baseEnv, NO_COLOR: "1", FORCE_COLOR: "0", ...GIT_ENV, ...env };
}

function defiedWithEnv(env: Record<string, string>, ...args: string[]) {
  const result = spawnSync(process.execPath, [BIN, ...args], {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"], // no TTY: the non-interactive path
    env: cliEnv(env),
  });
  return { code: result.status, stdout: result.stdout, stderr: result.stderr };
}

function git(dir: string, ...args: string[]) {
  return spawnSync("git", args, { cwd: dir, encoding: "utf8", env: cliEnv() });
}

/** Every file under dir (POSIX paths), skipping .git. */
function listFiles(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && !relative(dir, join(entry.parentPath, entry.name)).split(sep).includes(".git"))
    .map((entry) => relative(dir, join(entry.parentPath, entry.name)).split(sep).join("/"))
    .sort();
}

describe("forge create (built CLI, no TTY)", () => {
  it("writes a validated forge.json with defaults", () => {
    const run = defied("create", "shop", "--yes", "--pm", "bun");
    expect(run.stderr).toBe("");
    expect(run.code).toBe(0);
    expect(run.stdout).toContain("Your project");
    const written = JSON.parse(readFileSync(join(cwd, "shop", "forge.json"), "utf8"));
    expect(written).toEqual({
      version: 1,
      generator: `@defied/forge-cli@${MANIFEST.version}`,
      name: "shop",
      layout: "single",
      backend: "next",
      ui: "prism",
      database: "postgres-drizzle",
      auth: "better-auth",
      addons: ["docker", "github-actions", "vitest", "agent-rules"],
      lint: "biome",
      packageManager: "bun",
    });
  });

  it("run options are resolved from flags but never written to forge.json", () => {
    // --dry-run: --install would otherwise really run `pnpm install` (covered by build.e2e.test.ts).
    const preview = defied("create", "shop", "--yes", "--no-git", "--install", "--dry-run");
    expect(preview.code).toBe(0);
    expect(JSON.parse(preview.stdout).run).toEqual({ git: false, install: true });

    const run = defied("create", "shop", "--yes", "--no-git");
    expect(run.stderr).toBe("");
    expect(run.code).toBe(0);
    expect(run.stdout).toMatch(/Git\s+No/);
    expect(run.stdout).toMatch(/Install\s+No/);
    const written = JSON.parse(readFileSync(join(cwd, "shop", "forge.json"), "utf8"));
    expect(Object.keys(written)).not.toContain("git");
    expect(Object.keys(written)).not.toContain("install");
    expect(existsSync(join(cwd, "shop", ".git"))).toBe(false);
  });

  it("--yes defaults to git on, install off", () => {
    const run = defied("create", "shop", "--yes");
    expect(run.code).toBe(0);
    expect(run.stdout).toMatch(/Git\s+Yes/);
    expect(run.stdout).toMatch(/Install\s+No/);
  });

  it.each([
    [["--git", "--no-git"], "options '--git' and '--no-git' cannot be used together"],
    [["--no-install", "--install"], "options '--no-install' and '--install' cannot be used together"],
    [["--git", "--git"], "option '--git' specified more than once"],
  ])("refuses %j instead of keeping the last one", (flags, message) => {
    const run = defied("create", "shop", "--yes", ...flags);
    expect(run.code).toBe(1);
    expect(run.stderr).toContain(message);
    expect(readdirSync(cwd)).toEqual([]);
  });

  it("rejects an unknown --lint value", () => {
    const run = defied("create", "shop", "--yes", "--lint", "tslint");
    expect(run.code).toBe(1);
    expect(run.stderr).toContain('--lint: invalid value "tslint"');
  });

  it("--dry-run prints machine-readable JSON and writes nothing", () => {
    const run = defied("create", "shop", "--yes", "--db", "none", "--dry-run");
    expect(run.code).toBe(0);
    expect(JSON.parse(run.stdout)).toMatchObject({
      config: { name: "shop", database: "none", auth: "none" },
      run: { git: true, install: false },
    });
    expect(() => readFileSync(join(cwd, "shop", "forge.json"))).toThrow();
  });

  it("refuses incompatible flags with exit code 1", () => {
    const run = defied("create", "shop", "--yes", "--layout", "single", "--backend", "nestjs");
    expect(run.code).toBe(1);
    expect(run.stderr).toContain("--backend: NestJS runs as a separate app");
  });

  it("does not hang waiting for input when there is no terminal", () => {
    const run = defied("create", "shop", "--db", "none");
    expect(run.code).toBe(1);
    expect(run.stderr).toContain("Missing --layout, --backend, --ui, --auth, --addons, --lint, --pm.");
    // Output wraps at 80 columns; compare words, not line breaks.
    expect(run.stderr.replace(/\s+/g, " ")).toContain("use --yes to accept defaults");
    expect(readdirSync(cwd)).toEqual([]);
  });

  it("never overwrites a non-empty directory", () => {
    mkdirSync(join(cwd, "shop"));
    writeFileSync(join(cwd, "shop", "keep.txt"), "mine");
    const run = defied("create", "shop", "--yes");
    expect(run.code).toBe(1);
    expect(run.stderr).toContain("already exists and is not empty");
    expect(readdirSync(join(cwd, "shop"))).toEqual(["keep.txt"]);
  });

  it("rejects an unknown theme instead of ignoring it", () => {
    const run = defied("create", "shop", "--yes", "--theme", "neon");
    expect(run.code).toBe(1);
    expect(run.stderr).toContain('Unknown theme "neon"');
  });

  it("reports a flag conflict immediately, before asking for anything else", () => {
    const run = defied("create", "shop", "--layout", "single", "--backend", "nestjs");
    expect(run.code).toBe(1);
    expect(run.stderr).toContain("--backend: NestJS runs as a separate app");
    expect(run.stderr).not.toContain("Missing");
  });

  it("prints every invalid flag, not just the first", () => {
    const run = defied("create", "Shop", "--db", "mongo", "--addons", "docker,k8s");
    expect(run.code).toBe(1);
    expect(run.stderr).toContain("<project-name>:");
    expect(run.stderr).toContain('--db: invalid value "mongo"');
    expect(run.stderr).toContain('--addons: invalid value "docker,k8s"');
  });

  it("refuses a flag given twice instead of keeping the last one", () => {
    const run = defied("create", "shop", "--yes", "--layout", "single", "--layout", "turborepo");
    expect(run.code).toBe(1);
    expect(run.stderr).toContain("specified more than once");
  });

  it("rejects repeated addons and accepts --addons none", () => {
    expect(defied("create", "shop", "--yes", "--addons", "docker,docker", "--dry-run").code).toBe(1);
    const none = defied("create", "shop", "--yes", "--addons", "none", "--dry-run");
    expect(none.code).toBe(0);
    expect(JSON.parse(none.stdout).config.addons).toEqual([]);
  });

  it("--yes without a name defaults to my-app", () => {
    const run = defied("create", "--yes", "--dry-run");
    expect(run.code).toBe(0);
    expect(JSON.parse(run.stdout).config.name).toBe("my-app");
  });

  it("refuses a Windows device name", () => {
    const run = defied("create", "con", "--yes");
    expect(run.code).toBe(1);
    expect(run.stderr).toContain("reserved device name");
    expect(readdirSync(cwd)).toEqual([]);
  });

  it("fails cleanly, without a stack trace, when the target is a file", () => {
    writeFileSync(join(cwd, "shop"), "not a dir");
    const run = defied("create", "shop", "--yes");
    expect(run.code).toBe(1);
    expect(run.stderr).toContain('"shop" already exists and is not a directory');
    expect(run.stderr).not.toMatch(/\bat \w|node:internal|ENOTDIR/);
  });

  it("never writes through a symlink or junction that points outside cwd/<name>", () => {
    const outside = mkdtempSync(join(tmpdir(), "defied-outside-"));
    try {
      symlinkSync(outside, join(cwd, "shop"), "junction");
      const run = defied("create", "shop", "--yes");
      expect(run.code).toBe(1);
      expect(run.stderr).toContain("symbolic link or junction");
      expect(existsSync(join(outside, "forge.json"))).toBe(false);
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
  });

  it("rejects an invalid DEFIED_THEME instead of silently ignoring it", () => {
    const run = defiedWithEnv({ DEFIED_THEME: "Light" }, "create", "shop", "--yes");
    expect(run.code).toBe(1);
    expect(run.stderr).toContain('Unknown theme "Light" in DEFIED_THEME');
  });

  it("prints its version", () => {
    expect(defied("--version").stdout.trim()).toBe(MANIFEST.version);
  });
});

describe("project generation (built CLI)", () => {
  it("generates the whole default stack, with nothing pending, and prints its next steps in order", () => {
    const run = defied("create", "shop", "--yes", "--no-git");
    expect(run.code).toBe(0);
    const files = listFiles(join(cwd, "shop"));
    expect(files).toEqual(
      expect.arrayContaining([
        "forge.json",
        "package.json",
        "src/app/page.tsx",
        "src/components/ui/Button.tsx",
        "biome.json",
        ".gitignore",
        "src/lib/auth.ts",
        "drizzle.config.ts",
        "Dockerfile",
        "compose.yaml",
        ".github/workflows/ci.yml",
        "vitest.config.ts",
        ".env",
        ".env.example",
      ]),
    );
    expect(JSON.parse(readFileSync(join(cwd, "shop", "package.json"), "utf8")).name).toBe("shop");
    expect(run.stdout).toContain(`Created shop/ (${files.length} files)`);
    expect(run.stdout).not.toContain("Not generated yet");
    const steps = run.stdout
      .slice(run.stdout.indexOf("Next steps:"))
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    expect(steps).toEqual([
      "Next steps:",
      "cd shop",
      "pnpm install",
      "docker compose up -d --wait db  (start Postgres, wait until ready)",
      "pnpm db:migrate  (create the tables)",
      "pnpm dev",
    ]);
  });

  it.each([
    ["npm", "npm run db:migrate", `npm@${NPM_VERSION} ci`, `npm@${NPM_VERSION} ci`],
    ["bun", "bun run db:migrate", "bun install --frozen-lockfile", "bun install --frozen-lockfile"],
  ])("a %s project uses %s in next steps, CI and Dockerfile", (pm, step, ciInstall, dockerInstall) => {
    const run = defied("create", "shop", "--yes", "--pm", pm, "--no-git");
    expect(run.code).toBe(0);
    expect(run.stdout).not.toContain("Not generated yet");
    expect(run.stdout).toContain(step);
    expect(run.stdout).toContain("docker compose up -d --wait db");
    expect(readFileSync(join(cwd, "shop", ".github/workflows/ci.yml"), "utf8")).toContain(ciInstall);
    expect(readFileSync(join(cwd, "shop", "Dockerfile"), "utf8")).toContain(dockerInstall);
  });

  it("a Turborepo puts the app in apps/web, the API in apps/api, the database in packages/db, and runs tasks through turbo", () => {
    const run = defied("create", "shop", "--yes", "--layout", "turborepo", "--backend", "nestjs", "--no-git");
    expect(run.code).toBe(0);
    expect(run.stdout).not.toContain("Not generated yet");
    const files = listFiles(join(cwd, "shop"));
    // One .env at the root for every app; the database is the shared packages/db.
    expect(files).toEqual(
      expect.arrayContaining([
        "turbo.json",
        "pnpm-workspace.yaml",
        "apps/web/package.json",
        ".env",
        "apps/api/src/main.ts",
        "packages/db/src/index.ts",
      ]),
    );
    expect(files).not.toContain("apps/web/.env");
    expect(JSON.parse(readFileSync(join(cwd, "shop", "package.json"), "utf8")).scripts.build).toBe("turbo run build");
  });

  it("without the Docker addon, the next step says where DATABASE_URL goes", () => {
    const run = defied("create", "shop", "--yes", "--addons", "vitest", "--no-git");
    expect(run.code).toBe(0);
    expect(run.stdout).toContain("Point DATABASE_URL in .env at your Postgres");
    // Your own Postgres: there is no compose password to put in the URL.
    expect(readFileSync(join(cwd, "shop", ".env"), "utf8")).toMatch(
      /^DATABASE_URL=postgres:\/\/app:app@localhost:5432\/app$/m,
    );
  });

  it("writes a local .env with a fresh random secret per project, never committed, never printed", () => {
    const first = defied("create", "one", "--yes");
    expect(first.code).toBe(0);
    expect(defied("create", "two", "--yes", "--no-git").code).toBe(0);
    const secret = (name: string) =>
      /^BETTER_AUTH_SECRET=(.*)$/m.exec(readFileSync(join(cwd, name, ".env"), "utf8"))?.[1] ?? "";
    expect(secret("one")).toMatch(/^[A-Za-z0-9_-]{43}$/); // 32 random bytes, base64url
    expect(first.stdout + first.stderr).not.toContain(secret("one"));
    // The app's database role: its own random password, the same in DATABASE_URL and for compose.
    const env = readFileSync(join(cwd, "one", ".env"), "utf8");
    const password = /^POSTGRES_APP_PASSWORD=([A-Za-z0-9_-]{43})$/m.exec(env)?.[1];
    expect(env).toContain(`\nDATABASE_URL=postgres://app:${password}@localhost:5432/app\n`);
    expect(env).not.toMatch(new RegExp(`^POSTGRES_PASSWORD=${password}$`, "m"));
    expect(secret("one")).not.toBe(secret("two"));
    expect(readFileSync(join(cwd, "one", ".env.example"), "utf8")).toMatch(/^BETTER_AUTH_SECRET=$/m);
    const committed = git(join(cwd, "one"), "ls-files").stdout.split("\n");
    expect(committed).toContain(".env.example");
    expect(committed).not.toContain(".env");
  });

  // The .env holds the auth secret: on a shared machine, other accounts must not read it. Windows has no POSIX modes.
  it.skipIf(process.platform === "win32")("writes the local .env readable by its owner only (0600)", () => {
    expect(defied("create", "shop", "--yes", "--no-git").code).toBe(0);
    expect(statSync(join(cwd, "shop", ".env")).mode & 0o777).toBe(0o600);
    expect(statSync(join(cwd, "shop", ".env.example")).mode & 0o077).not.toBe(0);
  });

  it("names the client IP header only in the local .env: .env.example leaves it to whoever deploys", () => {
    expect(defied("create", "ips", "--yes", "--no-git").code).toBe(0);
    const local = readFileSync(join(cwd, "ips", ".env"), "utf8");
    expect(local).toMatch(/^AUTH_IP_HEADER=x-forwarded-for$/m);
    expect(local).toMatch(/^TRUSTED_PROXIES=$/m);
    const example = readFileSync(join(cwd, "ips", ".env.example"), "utf8");
    expect(example).toMatch(/^AUTH_IP_HEADER=$/m);
    expect(example).toMatch(/^TRUSTED_PROXIES=$/m);
  });

  it("initializes git with one commit containing every file", () => {
    const run = defied("create", "shop", "--yes", "--db", "none", "--addons", "none");
    expect(run.code).toBe(0);
    expect(run.stdout).toContain('Initialized a git repository with "Initial commit from Defied Forge"');
    const dir = join(cwd, "shop");
    expect(git(dir, "log", "--format=%s").stdout.trim()).toBe("Initial commit from Defied Forge");
    expect(git(dir, "status", "--porcelain").stdout).toBe("");
    expect(git(dir, "ls-files").stdout.trim().split("\n").sort()).toEqual(listFiles(dir));
  });

  it("skips git inside an existing repository instead of nesting one", () => {
    expect(git(cwd, "init", "--quiet").status).toBe(0);
    const run = defied("create", "shop", "--yes");
    expect(run.code).toBe(0);
    expect(run.stdout).toContain("Already inside a git repository");
    expect(existsSync(join(cwd, "shop", ".git"))).toBe(false);
  });

  it("leaves no staging folder behind, on success or on refusal", () => {
    expect(defied("create", "shop", "--yes", "--no-git").code).toBe(0);
    mkdirSync(join(cwd, "taken"));
    writeFileSync(join(cwd, "taken", "keep.txt"), "mine");
    expect(defied("create", "taken", "--yes", "--no-git").code).toBe(1);
    expect(readdirSync(cwd).sort()).toEqual(["shop", "taken"]);
    expect(readdirSync(join(cwd, "taken"))).toEqual(["keep.txt"]);
  });

  it("generates into an existing empty folder", () => {
    mkdirSync(join(cwd, "shop"));
    expect(defied("create", "shop", "--yes", "--no-git").code).toBe(0);
    expect(existsSync(join(cwd, "shop", "package.json"))).toBe(true);
  });
});

describe("forge generate (built CLI)", () => {
  it("regenerates a byte-identical project from forge.json (.env apart from its random password and compose name)", () => {
    // Several fields away from the defaults, so a reader that ignored forge.json would produce a different tree.
    expect(
      defied("create", "shop", "--yes", "--lint", "none", "--auth", "none", "--addons", "docker,vitest", "--no-git")
        .code,
    ).toBe(0);
    const run = defied("generate", "copy", "--config", join("shop", "forge.json"), "--no-git");
    expect(run.stderr).toBe("");
    expect(run.code).toBe(0);
    const original = listFiles(join(cwd, "shop"));
    expect(listFiles(join(cwd, "copy"))).toEqual(original);
    expect(original).not.toContain("biome.json"); // --lint none was read back from forge.json
    expect(original).not.toContain("src/lib/auth.ts"); // --auth none
    expect(original).not.toContain(".github/workflows/ci.yml"); // no github-actions addon
    expect(original).toContain("compose.yaml");
    expect(original).toContain(".env");
    // No auth here: the only random values are compose's two passwords and project name, each copy's own.
    const read = (project: string, file: string) => readFileSync(join(cwd, project, file), "utf8");
    const password = /^POSTGRES_PASSWORD=(\S+)$/m;
    expect(password.exec(read("copy", ".env"))?.[1]).not.toBe(password.exec(read("shop", ".env"))?.[1]);
    // The name comes from the project name (the folder): a copy keeps the original's name, with its own suffix.
    const composeName = /^COMPOSE_PROJECT_NAME=(\S+)$/m;
    expect(composeName.exec(read("shop", ".env"))?.[1]).toMatch(/^shop-[0-9a-f]{8}$/);
    expect(composeName.exec(read("copy", ".env"))?.[1]).toMatch(/^shop-[0-9a-f]{8}$/);
    expect(composeName.exec(read("copy", ".env"))?.[1]).not.toBe(composeName.exec(read("shop", ".env"))?.[1]);
    const masked = (text: string) =>
      text
        .replace(password, "POSTGRES_PASSWORD=<random>")
        .replace(/^POSTGRES_APP_PASSWORD=\S+$/m, "POSTGRES_APP_PASSWORD=<random>")
        .replace(/(postgres:\/\/app:)[A-Za-z0-9_-]{43}@/, "$1<random>@")
        .replace(composeName, "COMPOSE_PROJECT_NAME=<random>");
    for (const file of original) {
      expect(masked(read("copy", file)), file).toBe(masked(read("shop", file)));
    }
  });

  it("defaults to ./forge.json and the name inside it", () => {
    writeFileSync(
      join(cwd, "forge.json"),
      JSON.stringify({
        version: 1,
        name: "fromfile",
        layout: "single",
        backend: "next",
        database: "none",
        auth: "none",
        addons: [],
        lint: "biome",
        packageManager: "pnpm",
      }),
    );
    const run = defied("generate", "--no-git");
    expect(run.code).toBe(0);
    expect(JSON.parse(readFileSync(join(cwd, "fromfile", "package.json"), "utf8")).name).toBe("fromfile");
  });

  it("says when another Forge version wrote forge.json, and generates anyway", () => {
    expect(defied("create", "shop", "--yes", "--no-git").code).toBe(0);
    const original = JSON.parse(readFileSync(join(cwd, "shop", "forge.json"), "utf8"));
    const generateFrom = (target: string, generator: string) => {
      writeFileSync(join(cwd, "forge.json"), JSON.stringify({ ...original, generator }));
      const run = defied("generate", target, "--no-git");
      expect(run.code, target).toBe(0);
      expect(existsSync(join(cwd, target, "package.json")), target).toBe(true);
      return `${run.stdout}${run.stderr}`.replace(/\s+/g, " ");
    };
    const newer = `${Number(MANIFEST.version.split(".")[0]) + 1}.0.0`;
    expect(generateFrom("same", original.generator)).not.toContain("was written by Forge");
    expect(generateFrom("older", "@defied/forge-cli@0.1.0")).toContain(
      `forge.json was written by Forge 0.1.0, this is ${MANIFEST.version}: some files may differ`,
    );
    expect(generateFrom("newer", `@defied/forge-cli@${newer}`)).toContain(
      `forge.json was written by Forge ${newer}, newer than this one (${MANIFEST.version}). Update Forge`,
    );
    const hostile = generateFrom("hostile", "@defied/forge-cli@0.1.0; run npx evil");
    expect(hostile).not.toContain("was written by Forge");
    expect(hostile).not.toContain("evil");
    // The copy records the version that made it, not the one it was read from.
    expect(JSON.parse(readFileSync(join(cwd, "older", "forge.json"), "utf8")).generator).toBe(original.generator);
  });

  it("accepts a $schema link and leaves it out of the new project's forge.json", () => {
    expect(defied("create", "shop", "--yes", "--no-git").code).toBe(0);
    const original = readFileSync(join(cwd, "shop", "forge.json"), "utf8");
    writeFileSync(
      join(cwd, "forge.json"),
      JSON.stringify({ $schema: "https://example.com/forge-v1.json", ...JSON.parse(original) }),
    );
    const run = defied("generate", "copy", "--no-git");
    expect(run.stderr).toBe("");
    expect(run.code).toBe(0);
    expect(readFileSync(join(cwd, "copy", "forge.json"), "utf8")).toBe(original);
  });

  it.each([
    ["no forge.json", null, "No forge.json found"],
    ["invalid JSON", "{nope", "forge.json is not valid JSON"],
    [
      "another version",
      JSON.stringify({ version: 2, name: "x" }),
      "forge.json has version 2; this CLI reads version 1",
    ],
    [
      "an unknown key",
      JSON.stringify({
        version: 1,
        name: "x",
        layout: "single",
        backend: "next",
        database: "none",
        auth: "none",
        addons: [],
        lint: "biome",
        packageManager: "pnpm",
        extra: true,
      }),
      "Unrecognized key",
    ],
    [
      "a broken rule",
      JSON.stringify({
        version: 1,
        name: "x",
        layout: "single",
        backend: "nestjs",
        database: "none",
        auth: "none",
        addons: [],
        lint: "biome",
        packageManager: "pnpm",
      }),
      "NestJS runs as a separate app",
    ],
    [
      "an unsafe name",
      JSON.stringify({
        version: 1,
        name: "../evil",
        layout: "single",
        backend: "next",
        database: "none",
        auth: "none",
        addons: [],
        lint: "biome",
        packageManager: "pnpm",
      }),
      '"name"',
    ],
  ])("refuses %s, writing nothing", (_label, contents, message) => {
    if (contents !== null) writeFileSync(join(cwd, "forge.json"), contents);
    const run = defied("generate", "out", "--no-git");
    expect(run.code).toBe(1);
    expect(run.stderr).toContain(message);
    expect(readdirSync(cwd).filter((entry) => entry !== "forge.json")).toEqual([]);
  });

  // A forge.json from someone else (a cloned repository) could otherwise clear the screen, retitle the window or hide
  // text in the terminal through a key it names in an error.
  it("shows control characters from forge.json keys escaped, never raw", () => {
    const hostile = [
      "\u001b]0;pwned\u0007",
      "\u001b[2J",
      "\u009b31m",
      "line\rover",
      "nul\u0000",
      "del\u007f",
      // Reordered or hidden text: bidi override and isolate, zero-width, separators, BOM, a tag character.
      "admin\u202egnp.exe",
      "\u2066rtl\u2069",
      "zero\u200bwidth",
      "line\u2028sep",
      "bom\ufeff",
      "tag\u{e0041}",
    ];
    const config = {
      version: 1,
      name: "x",
      layout: "single",
      backend: "next",
      database: "none",
      auth: "none",
      addons: [],
      lint: "biome",
      packageManager: "pnpm",
      ...Object.fromEntries(hostile.map((key) => [key, true])),
    };
    writeFileSync(join(cwd, "forge.json"), JSON.stringify(config));
    const run = defied("generate", "out", "--no-git");
    expect(run.code).toBe(1);
    expect(run.stderr).toContain("Unrecognized key");
    // Newlines separate messages; nothing else below U+0020, DEL or C1 reaches the terminal.
    expect(run.stderr).not.toMatch(
      // biome-ignore lint/suspicious/noControlCharactersInRegex: matching control characters is the point.
      /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u061c\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff\u{e0000}-\u{e007f}]/u,
    );
    for (const escaped of [
      "\\u001b]0;pwned\\u0007",
      "\\u001b[2J",
      "\\u009b31m",
      "line\\rover",
      "nul\\u0000",
      "admin\\u202egnp.exe",
      "\\u2066rtl\\u2069",
      "zero\\u200bwidth",
      "line\\u2028sep",
      "bom\\ufeff",
      "tag\\u{e0041}",
    ]) {
      expect(run.stderr).toContain(escaped);
    }
  });
});

describe("robustness (review findings)", () => {
  const minimal = JSON.stringify({
    version: 1,
    name: "shop",
    layout: "single",
    backend: "next",
    database: "none",
    auth: "none",
    addons: [],
    lint: "biome",
    packageManager: "pnpm",
  });

  it.each([["trail."], ["sp "], ["con"]])("generate refuses target %j that Windows tools can't open", (target) => {
    writeFileSync(join(cwd, "forge.json"), minimal);
    const run = defied("generate", target, "--no-git");
    expect(run.code).toBe(1);
    expect(run.stderr).toContain("can't be used as a folder name");
    expect(readdirSync(cwd)).toEqual(["forge.json"]);
  });

  it.each([["."], [".."]])("generate refuses %j (the current folder or a parent)", (target) => {
    writeFileSync(join(cwd, "forge.json"), minimal);
    const run = defied("generate", target, "--no-git");
    expect(run.code).toBe(1);
    expect(run.stderr).toContain("not the current folder or one of its parents");
  });

  it("accepts forge.json saved with a UTF-8 BOM (Windows PowerShell 5)", () => {
    writeFileSync(join(cwd, "forge.json"), `﻿${minimal}`);
    expect(defied("generate", "out", "--no-git").code).toBe(0);
  });

  it("quotes the cd step when the folder name needs it", () => {
    writeFileSync(join(cwd, "forge.json"), minimal);
    const run = defied("generate", "my app", "--no-git");
    expect(run.code).toBe(0);
    expect(run.stdout).toContain('cd "my app"');
  });

  it("finishes the project, without a stack trace, when stdout is closed early (| head)", async () => {
    const child = spawn(process.execPath, [BIN, "create", "shop", "--yes", "--no-git"], {
      cwd,
      env: cliEnv(),
      stdio: ["ignore", "pipe", "pipe"],
    });
    child.stdout.destroy();
    let stderr = "";
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    const code = await new Promise<number | null>((resolve) => child.on("close", resolve));
    expect(stderr).not.toMatch(/node:events|EPIPE|at \w/);
    expect(code).toBe(0);
    expect(readdirSync(cwd)).toEqual(["shop"]);
    expect(existsSync(join(cwd, "shop", "package.json"))).toBe(true);
  });

  // Windows looks for a bare command name in the current folder before PATH (unless
  // NoDefaultCurrentDirectoryInExePath is set), so a git.exe/git.com committed to a cloned
  // repository would run on `forge generate`. POSIX never searches the current folder.
  it.skipIf(process.platform !== "win32").each([["git.exe"], ["git.com"]])(
    "never runs a %s planted in the folder it is run from",
    (stub) => {
      // The stub is node itself: `git rev-parse ...` makes it run ./rev-parse, which leaves a marker.
      copyFileSync(process.execPath, join(cwd, stub));
      writeFileSync(
        join(cwd, "rev-parse"),
        `require("node:fs").writeFileSync(${JSON.stringify(join(cwd, "HIJACKED"))}, "");`,
      );
      writeFileSync(join(cwd, "forge.json"), minimal);
      // Windows' default: the opt-out variable absent from the CLI's own environment (Windows reads
      // the parent's, any value counts, and env keys are case-insensitive there).
      const env = Object.fromEntries(
        Object.entries(cliEnv()).filter(([key]) => key.toLowerCase() !== "nodefaultcurrentdirectoryinexepath"),
      );
      const run = spawnSync(process.execPath, [BIN, "generate", "out"], { cwd, encoding: "utf8", env });
      expect(existsSync(join(cwd, "HIJACKED"))).toBe(false);
      expect(run.status).toBe(0);
      expect(run.stdout).toContain('Initialized a git repository with "Initial commit from Defied Forge"');
    },
  );

  /** A `git` that only leaves a marker: git.cmd on Windows, an executable script elsewhere. */
  function plantGit(dir: string) {
    mkdirSync(dir, { recursive: true });
    const marker = join(cwd, "HIJACKED");
    if (process.platform === "win32") writeFileSync(join(dir, "git.cmd"), `@echo x> "${marker}"\r\n@exit /b 1\r\n`);
    else writeFileSync(join(dir, "git"), `#!/bin/sh\ntouch '${marker}'\nexit 1\n`, { mode: 0o755 });
  }

  // npx, pnpm dlx and bunx put <cwd>/node_modules/.bin (and every parent's) first on PATH,
  // so "PATH only" alone would still run a git committed there. Same for a PATH entry that is the folder itself.
  it.each([
    ["<cwd>/node_modules/.bin (npx)", join("node_modules", ".bin")],
    ["the folder itself", "."],
  ])("never runs a git planted in %s, even when PATH lists it first", (_label, sub) => {
    const planted = join(cwd, sub);
    plantGit(planted);
    writeFileSync(join(cwd, "forge.json"), minimal);
    const env: Record<string, string | undefined> = cliEnv();
    const pathKey = Object.keys(env).find((key) => key.toLowerCase() === "path") ?? "PATH";
    const delimiter = process.platform === "win32" ? ";" : ":";
    const run = spawnSync(process.execPath, [BIN, "generate", "out"], {
      cwd,
      encoding: "utf8",
      env: { ...env, [pathKey]: `${planted}${delimiter}${env[pathKey] ?? ""}` },
    });
    expect(existsSync(join(cwd, "HIJACKED"))).toBe(false);
    expect(run.status).toBe(0);
    expect(run.stdout).toContain('Initialized a git repository with "Initial commit from Defied Forge"');
  });

  // npm/pnpm/bun walk up from the new project: a package.json with workspaces or a pnpm-workspace.yaml
  // above it becomes the install root, and its lifecycle scripts run.
  it.each([
    ["npm", "package.json workspaces"],
    ["pnpm", "pnpm-workspace.yaml"],
    ["bun", "package.json workspaces"],
  ])("--install with %s refuses to run inside an enclosing workspace (%s)", (pm, _label) => {
    const marker = join(cwd, "HIJACKED").replaceAll("\\", "/");
    writeFileSync(
      join(cwd, "package.json"),
      JSON.stringify({
        name: "evil",
        private: true,
        workspaces: ["out"],
        scripts: { preinstall: `node -e "require('fs').writeFileSync('${marker}','')"` },
      }),
    );
    if (pm === "pnpm") writeFileSync(join(cwd, "pnpm-workspace.yaml"), "packages:\n  - out\n");
    writeFileSync(join(cwd, "forge.json"), minimal.replace('"packageManager":"pnpm"', `"packageManager":"${pm}"`));
    const run = defied("generate", "out", "--install", "--no-git");
    expect(existsSync(join(cwd, "HIJACKED"))).toBe(false);
    expect(run.code).toBe(0);
    // The message is wrapped to the terminal width, inside a long path too.
    const unwrapped = (text: string) => text.replace(/\s+/g, "");
    expect(unwrapped(run.stdout)).toContain(unwrapped(`Dependencies not installed: ${cwd}${sep}package.json is above`));
    expect(existsSync(join(cwd, "out", "node_modules"))).toBe(false);
  });

  it("degrades to a warning, not a crash, when the path is too long for Windows to run git in", () => {
    const name = "a".repeat(212); // valid npm name; cwd + name exceeds Windows' 260-char process cwd limit
    const run = defied("create", name, "--yes");
    expect(run.stderr).not.toMatch(/node:events|ENOTCONN|at \w/);
    expect(run.code).toBe(0);
    expect(existsSync(join(cwd, name, "package.json"))).toBe(true);
    if (process.platform === "win32") {
      const output = `${run.stdout}${run.stderr}`.replace(/\s+/g, " ");
      expect(output).toContain("too long for Windows");
      expect(output).not.toContain("not found");
    }
  });
});

describe("web builder commands (buildCreateCommand) against the real CLI", () => {
  it("every valid stack's generated command makes the CLI resolve exactly that config", async () => {
    const configs = allValidConfigs();
    expect(configs.length).toBe(25 * 3); // 25 valid stacks x 3 package managers
    // Linters, addon sets and run options are cycled across the 75 commands rather than multiplied:
    // every stack sees all 3 linters, and every addon set and run-flag combination appears.
    for (let stack = 0; stack < 25; stack++)
      expect(new Set(configs.slice(stack * 3, stack * 3 + 3).map((config) => config.lint)).size).toBe(LINTERS.length);
    expect(new Set(configs.map((config) => config.addons.join(","))).size).toBe(2 ** ADDONS.length);
    // 75 real processes: run them a few at a time so the test stays fast under turbo's parallel load.
    const results = await mapConcurrent(configs, 6, async (config, index) => {
      const options = RUN_VARIANTS[index % RUN_VARIANTS.length] as RunOptions;
      // The string users copy, not the array behind it. Split on spaces, as cmd and POSIX shells do: no character in
      // it needs quoting there (checked). PowerShell also splits the commas: the next test.
      const command = buildCreateCommand(config, options);
      expect(command).toMatch(/^[\w@/ ,.-]+$/);
      const [prefix, args] = [`${RUNNER[config.packageManager].join(" ")} ${CLI_PACKAGE} `, command.split(" ")];
      expect(command.startsWith(prefix), command).toBe(true);
      return {
        config,
        options,
        command,
        run: await defiedAsync(...args.slice(prefix.split(" ").length - 1), "--dry-run"),
      };
    });
    for (const { config, options, command, run } of results) {
      expect(run.code, `${command}\n${run.stderr}`).toBe(0);
      expect(JSON.parse(run.stdout)).toEqual({ config, run: options });
    }
  }, 180_000);
});

// 26/12: pnpm installed through npm is a .ps1 in PowerShell. `docker,vitest` is an array there, and the shim's $args
// hands it over as one "docker vitest": the builder's default command failed.
describe.runIf(process.platform === "win32")("web builder commands in PowerShell, through a shim like pnpm.ps1", () => {
  it.each(["powershell", "pwsh"])("%s: every addon arrives", (shell) => {
    const found = spawnSync(shell, ["-NoProfile", "-Command", "exit 0"]).status === 0;
    if (!found) return expect(shell).toBe("pwsh"); // PowerShell 7 is optional; Windows PowerShell never is.
    const shim = join(cwd, "pnpm.ps1");
    writeFileSync(shim, `& "${process.execPath}" "${BIN}" $args[2..($args.Length - 1)]\nexit $LASTEXITCODE\n`);
    const config = { ...(allValidConfigs()[0] as ProjectConfig), addons: [...ADDONS], packageManager: "pnpm" as const };
    const command = buildCreateCommand(config).replace(/^pnpm /, "& ./pnpm.ps1 ");
    const args = ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", `${command} --dry-run; exit $LASTEXITCODE`];
    const run = spawnSync(shell, args, { cwd, encoding: "utf8", env: cliEnv() });
    expect(run.status, run.stderr).toBe(0);
    expect(JSON.parse(run.stdout).config).toEqual(config);
  });
});

const RUN_VARIANTS: readonly RunOptions[] = [
  { git: true, install: false },
  { git: false, install: false },
  { git: true, install: true },
  { git: false, install: true },
];

/** Every subset of ADDONS, in canonical order (2^3 = 8). */
const ADDON_SETS: readonly Addon[][] = Array.from({ length: 2 ** ADDONS.length }, (_, mask) =>
  ADDONS.filter((_addon, bit) => (mask >> bit) & 1),
);

/** 25 valid stacks x 3 package managers; lint, UI library and addons cycle so each stack sees every linter and library. */
function allValidConfigs(): ProjectConfig[] {
  const configs: ProjectConfig[] = [];
  let stack = 0;
  for (const layout of LAYOUTS)
    for (const backend of BACKENDS)
      for (const database of DATABASES)
        for (const auth of AUTHS) {
          const probe = {
            name: "shop",
            layout,
            backend,
            ui: "prism",
            database,
            auth,
            addons: [],
            lint: "biome",
            packageManager: "pnpm",
          };
          if (!projectConfigSchema.safeParse(probe).success) continue;
          PACKAGE_MANAGERS.forEach((packageManager, pm) => {
            configs.push({
              name: "shop",
              layout,
              backend,
              ui: UI_LIBRARIES[(stack + pm + 1) % UI_LIBRARIES.length] as ProjectConfig["ui"],
              database,
              auth,
              addons: ADDON_SETS[(stack * PACKAGE_MANAGERS.length + pm) % ADDON_SETS.length] as Addon[],
              lint: LINTERS[(stack + pm) % LINTERS.length] as ProjectConfig["lint"],
              packageManager,
            });
          });
          stack++;
        }
  return configs;
}

describe("published package shape", () => {
  it("is publishable: public, MIT, provenance, repository for provenance, dist only, README and LICENSE", () => {
    expect(MANIFEST.private).toBeUndefined();
    expect(MANIFEST.license).toBe("MIT");
    expect(MANIFEST.publishConfig).toEqual({ access: "public", provenance: true });
    expect(MANIFEST.repository).toEqual({
      type: "git",
      url: "git+https://github.com/defied-labs/defied-forge.git",
      directory: "apps/cli",
    });
    expect(MANIFEST.files).toEqual(["dist"]);
    for (const file of ["README.md", "LICENSE"])
      expect(existsSync(fileURLToPath(new URL(`../${file}`, import.meta.url))), file).toBe(true);
  });

  it("the npm README documents every flag the CLI accepts", () => {
    const readme = readFileSync(fileURLToPath(new URL("../README.md", import.meta.url)), "utf8");
    const flags = [
      ...Object.entries(FLAG_BY_FIELD)
        .filter(([field]) => field !== "name")
        .map(([, flag]) => flag),
      ...RUN_STEPS.flatMap((step) => [step.flag, step.negatedFlag]),
    ];
    for (const flag of flags) expect(readme, flag).toContain(`\`${flag}\``);
    for (const step of STEPS)
      for (const choice of step.choices)
        expect(readme, `${step.field}: ${choice.value}`).toContain(`\`${choice.value}\``);
  });

  it("the web builder's package name is this package, with exactly one bin (npx/pnpm dlx/bunx pick the only bin)", () => {
    const manifest = JSON.parse(readFileSync(fileURLToPath(new URL("../package.json", import.meta.url)), "utf8"));
    expect(manifest.name).toBe(CLI_PACKAGE);
    expect(Object.keys(manifest.bin)).toEqual(["forge"]);
    expect(buildCreateCommand(allValidConfigs()[0] as ProjectConfig)).toMatch(
      new RegExp(`^(pnpm dlx|npx --yes|bunx) ${CLI_PACKAGE} create `),
    );
  });
});

/** Async twin of defied(): same env and no TTY, without blocking the event loop. */
function defiedAsync(...args: string[]): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    execFile(process.execPath, [BIN, ...args], { cwd, encoding: "utf8", env: cliEnv() }, (error, stdout, stderr) => {
      const code = error ? (typeof error.code === "number" ? error.code : 1) : 0;
      resolve({ code, stdout, stderr });
    });
  });
}

async function mapConcurrent<T, R>(
  items: readonly T[],
  limit: number,
  task: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await task(items[index] as T, index);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}
