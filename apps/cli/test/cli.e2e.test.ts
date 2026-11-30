import { execFile, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  AUTHS,
  BACKENDS,
  ADDONS,
  type Addon,
  DATABASES,
  LAYOUTS,
  LINTERS,
  PACKAGE_MANAGERS,
  type ProjectConfig,
  type RunOptions,
  CLI_PACKAGE,
  buildCreateCommand,
  createArgs,
  projectConfigSchema,
} from "@defied-forge/stack-config";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

// Exercises the built bundle (the `test` script runs tsup first): what `npx @defied/forge-cli` actually runs.
const BIN = fileURLToPath(new URL("../dist/index.js", import.meta.url));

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

function defiedWithEnv(env: Record<string, string>, ...args: string[]) {
  const { DEFIED_THEME: _ignored, ...baseEnv } = process.env;
  const result = spawnSync(process.execPath, [BIN, ...args], {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"], // no TTY: the non-interactive path
    env: { ...baseEnv, NO_COLOR: "1", FORCE_COLOR: "0", ...env },
  });
  return { code: result.status, stdout: result.stdout, stderr: result.stderr };
}

describe("forge create (built CLI, no TTY)", () => {
  it("writes a validated forge.json with defaults", () => {
    const run = defied("create", "shop", "--yes", "--pm", "bun");
    expect(run.stderr).toBe("");
    expect(run.code).toBe(0);
    expect(run.stdout).toContain("Your project");
    const written = JSON.parse(
      readFileSync(join(cwd, "shop", "forge.json"), "utf8"),
    );
    expect(written).toEqual({
      version: 1,
      generator: "@defied/forge-cli@0.0.0",
      name: "shop",
      layout: "single",
      backend: "next",
      database: "postgres-drizzle",
      auth: "better-auth",
      addons: ["docker", "github-actions", "vitest"],
      lint: "biome",
      packageManager: "bun",
    });
  });

  it("run options are shown in the recap but never written to forge.json", () => {
    const run = defied("create", "shop", "--yes", "--no-git", "--install");
    expect(run.stderr).toBe("");
    expect(run.code).toBe(0);
    expect(run.stdout).toMatch(/Git\s+No/);
    expect(run.stdout).toMatch(/Install\s+Yes/);
    const written = JSON.parse(readFileSync(join(cwd, "shop", "forge.json"), "utf8"));
    expect(Object.keys(written)).not.toContain("git");
    expect(Object.keys(written)).not.toContain("install");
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
    const run = defied(
      "create",
      "shop",
      "--yes",
      "--layout",
      "single",
      "--backend",
      "nestjs",
    );
    expect(run.code).toBe(1);
    expect(run.stderr).toContain("--backend: NestJS runs as a separate app");
  });

  it("does not hang waiting for input when there is no terminal", () => {
    const run = defied("create", "shop", "--db", "none");
    expect(run.code).toBe(1);
    expect(run.stderr).toContain(
      "Missing --layout, --backend, --auth, --addons, --lint, --pm.",
    );
    // Output wraps at 80 columns; compare words, not line breaks.
    expect(run.stderr.replace(/\s+/g, " ")).toContain(
      "use --yes to accept defaults",
    );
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
    const run = defied(
      "create",
      "shop",
      "--layout",
      "single",
      "--backend",
      "nestjs",
    );
    expect(run.code).toBe(1);
    expect(run.stderr).toContain("--backend: NestJS runs as a separate app");
    expect(run.stderr).not.toContain("Missing");
  });

  it("prints every invalid flag, not just the first", () => {
    const run = defied(
      "create",
      "Shop",
      "--db",
      "mongo",
      "--addons",
      "docker,k8s",
    );
    expect(run.code).toBe(1);
    expect(run.stderr).toContain("<project-name>:");
    expect(run.stderr).toContain('--db: invalid value "mongo"');
    expect(run.stderr).toContain('--addons: invalid value "docker,k8s"');
  });

  it("refuses a flag given twice instead of keeping the last one", () => {
    const run = defied(
      "create",
      "shop",
      "--yes",
      "--layout",
      "single",
      "--layout",
      "turborepo",
    );
    expect(run.code).toBe(1);
    expect(run.stderr).toContain("specified more than once");
  });

  it("rejects repeated addons and accepts --addons none", () => {
    expect(
      defied(
        "create",
        "shop",
        "--yes",
        "--addons",
        "docker,docker",
        "--dry-run",
      ).code,
    ).toBe(1);
    const none = defied(
      "create",
      "shop",
      "--yes",
      "--addons",
      "none",
      "--dry-run",
    );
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
    expect(run.stderr).toContain(
      '"shop" already exists and is not a directory',
    );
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
    const run = defiedWithEnv(
      { DEFIED_THEME: "Light" },
      "create",
      "shop",
      "--yes",
    );
    expect(run.code).toBe(1);
    expect(run.stderr).toContain('Unknown theme "Light" in DEFIED_THEME');
  });

  it("prints its version", () => {
    expect(defied("--version").stdout.trim()).toBe("0.0.0");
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
      const args = createArgs(config, options);
      return { config, options, args, run: await defiedAsync(...args, "--dry-run") };
    });
    for (const { config, options, args, run } of results) {
      expect(run.code, `${args.join(" ")}\n${run.stderr}`).toBe(0);
      expect(JSON.parse(run.stdout)).toEqual({ config, run: options });
    }
  }, 180_000);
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

/** 25 valid stacks x 3 package managers; lint and addons cycle so each stack sees every linter. */
function allValidConfigs(): ProjectConfig[] {
  const configs: ProjectConfig[] = [];
  let stack = 0;
  for (const layout of LAYOUTS)
    for (const backend of BACKENDS)
      for (const database of DATABASES)
        for (const auth of AUTHS) {
          const probe = { name: "shop", layout, backend, database, auth, addons: [], lint: "biome", packageManager: "pnpm" };
          if (!projectConfigSchema.safeParse(probe).success) continue;
          PACKAGE_MANAGERS.forEach((packageManager, pm) => {
            configs.push({
              name: "shop",
              layout,
              backend,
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
  it("the web builder's package name is this package, with exactly one bin (npx/pnpm dlx/bunx pick the only bin)", () => {
    const manifest = JSON.parse(
      readFileSync(
        fileURLToPath(new URL("../package.json", import.meta.url)),
        "utf8",
      ),
    );
    expect(manifest.name).toBe(CLI_PACKAGE);
    expect(Object.keys(manifest.bin)).toEqual(["forge"]);
    expect(buildCreateCommand(allValidConfigs()[0] as ProjectConfig)).toMatch(
      new RegExp(`^(pnpm dlx|npx --yes|bunx) ${CLI_PACKAGE} create `),
    );
  });
});

/** Async twin of defied(): same env and no TTY, without blocking the event loop. */
function defiedAsync(...args: string[]): Promise<{ code: number | null; stdout: string; stderr: string }> {
  const { DEFIED_THEME: _ignored, ...baseEnv } = process.env;
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      [BIN, ...args],
      { cwd, encoding: "utf8", env: { ...baseEnv, NO_COLOR: "1", FORCE_COLOR: "0" } },
      (error, stdout, stderr) => {
        const code = error ? (typeof error.code === "number" ? error.code : 1) : 0;
        resolve({ code, stdout, stderr });
      },
    );
  });
}

async function mapConcurrent<T, R>(items: readonly T[], limit: number, task: (item: T, index: number) => Promise<R>): Promise<R[]> {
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
