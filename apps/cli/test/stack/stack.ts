import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ProjectConfig, RunOptions } from "@defied-forge/stack-config";
import { PACKAGE_MANAGERS } from "@defied-forge/templates";
import { it } from "vitest";

/** The stack under test, its project folder and how commands run in it. Every module here reads the same ones. */

const BIN = fileURLToPath(new URL("../../dist/index.js", import.meta.url));
export const MINUTES = 60_000;
export const SKIP_DOCKER = process.env.FORGE_SKIP_DOCKER === "1";
export const PASSWORD = "correct horse battery staple";
export const FAKE_GITHUB = { GITHUB_CLIENT_ID: "forge-test-client", GITHUB_CLIENT_SECRET: "forge-test-secret" };
export const FAKE_GOOGLE = { GOOGLE_CLIENT_ID: "forge-test-google", GOOGLE_CLIENT_SECRET: "forge-test-google-secret" };
export const ARGS = (process.env.FORGE_BUILD_ARGS ?? "").split(/\s+/).filter(Boolean);
const SECRET_VARS = ["BETTER_AUTH_SECRET", "BETTER_AUTH_URL", "BETTER_AUTH_TRUSTED_ORIGINS", "DATABASE_URL"];
/**
 * Vitest mirrors Vite's env into process.env (BASE_URL="/", MODE, DEV, PROD, SSR, NODE_ENV=test).
 * None of them exist on a developer's machine or on GitHub, and Better Auth's client reads BASE_URL,
 * so child processes must not inherit them.
 */
const VITEST_VARS = new Set(["BASE_URL", "MODE", "DEV", "PROD", "SSR", "NODE_ENV", "TEST"]);
/**
 * `pnpm test:build` exports this repo's pnpm settings to its children as npm_config_* (minimumReleaseAge: 10080 among
 * them), and the generated project's `pnpm install` would obey them. A user's `forge create` never sees them.
 */
const isRepoPnpmConfig = (key: string) => key.toLowerCase().startsWith("npm_config_");
/**
 * Except the 7-day floor, given back on purpose (P1 decision, 23/12): CI and the matrix install generated projects
 * (third-party code) on runners, so a pnpm stack resolves no version younger than this repo's own installs may.
 * pnpm only; users' installs are unaffected. Docker builds install --frozen-lockfile from that lockfile. Our own scope
 * is excluded (P1, 23/12): versions.ts pins Prism releases days old, published here with trusted publishing.
 * Red team, 23/12: the exclude must be a list, and pnpm 10 reads only strings from npm_config_* (it looped over
 * "@defied/*" by character, and "*" let every package through). It goes in pnpm's own rc (XDG_CONFIG_HOME/pnpm/rc).
 */
const RELEASE_AGE_EXCLUDE = "@defied/*";
export const MINIMUM_RELEASE_AGE = Number(
  /^minimumReleaseAge: (\d+)$/m.exec(
    readFileSync(new URL("../../../../pnpm-workspace.yaml", import.meta.url), "utf8"),
  )?.[1],
);
if (!(MINIMUM_RELEASE_AGE > 0)) throw new Error("pnpm-workspace.yaml has no minimumReleaseAge");
const isInjected = (key: string) =>
  SECRET_VARS.includes(key) || VITEST_VARS.has(key) || key.startsWith("VITEST") || isRepoPnpmConfig(key);

/** For a pnpm stack, every child process (forge create's install, the CI clone's) gets the floor. */
const releaseAge = (): Record<string, string> =>
  config.packageManager === "pnpm"
    ? { npm_config_minimum_release_age: String(MINIMUM_RELEASE_AGE), XDG_CONFIG_HOME: join(root, "xdg-config") }
    : {};

/** Set once by createProject(); importers read the current value. */
export let root = "";
export let app = "";

const compose = `forgebuild${randomBytes(3).toString("hex")}`;
export const postgresContainer = `${compose}-postgres`;

const gitHome = () => join(root, "gitconfig");
export function env(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const base = Object.fromEntries(Object.entries(process.env).filter(([key]) => !isInjected(key)));
  return {
    ...base,
    NO_COLOR: "1",
    FORCE_COLOR: "0",
    NEXT_TELEMETRY_DISABLED: "1",
    COMPOSE_PROJECT_NAME: compose,
    GIT_CONFIG_GLOBAL: gitHome(),
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_AUTHOR_NAME: "Forge Test",
    GIT_AUTHOR_EMAIL: "forge-test@example.invalid",
    GIT_COMMITTER_NAME: "Forge Test",
    GIT_COMMITTER_EMAIL: "forge-test@example.invalid",
    ...releaseAge(),
    ...extra,
  };
}

/** The stack under test, resolved by the CLI itself (same defaults and rules as a user gets). */
export const { config, run } = resolveStack();
export const pm = PACKAGE_MANAGERS[config.packageManager];
export const hasDocker = config.addons.includes("docker");
export const hasAuth = config.auth === "better-auth";
export const needsDockerForDb = config.database === "postgres-drizzle";

/**
 * The auth checks run only for an auth stack. A wrong `hasAuth`, a describe skipped by mistake or a renamed condition
 * would turn every one of them into a skip and the run green: in CI (generate-build, the matrix), an auth stack fails
 * unless each of them ran. Locally, `-t` filters and FORGE_SKIP_DOCKER may skip them.
 */
export const AUTH_TESTS: string[] = [];
export function authIt(name: string, fn: () => Promise<void> | void, timeout?: number) {
  AUTH_TESTS.push(name);
  return it.runIf(hasAuth)(name, fn, timeout);
}

/** The Next.js app's folder: the repository root, or apps/web in a Turborepo. */
export const webDir = config.layout === "turborepo" ? "apps/web" : "";
/** A separate API server (apps/api) and its built entry point, when the backend runs on its own. */
export const apiEntry =
  config.layout === "turborepo"
    ? { hono: "dist/index.js", nestjs: "dist/main.js", next: undefined }[config.backend]
    : undefined;
/** GET /health on the API server: it reports the shared database when the stack has one. */
export const expectedApiHealth = config.database === "none" ? { ok: true } : { ok: true, database: "up" };

function resolveStack(): { config: ProjectConfig; run: RunOptions } {
  const result = spawnSync(process.execPath, [BIN, "create", "app", "--yes", ...ARGS, "--dry-run"], {
    encoding: "utf8",
  });
  if (result.status !== 0) throw new Error(`FORGE_BUILD_ARGS rejected by the CLI:\n${result.stderr}`);
  return JSON.parse(result.stdout) as { config: ProjectConfig; run: RunOptions };
}

/** Package managers that are .cmd shims on Windows are spawned through a shell there (constant arguments only). */
export function exec(command: string, args: readonly string[], extra: Record<string, string> = {}, cwd = app) {
  const shell = process.platform === "win32" && (command === "pnpm" || command === "npm");
  const result = spawnSync(command, args, { cwd, encoding: "utf8", env: env(extra), shell, timeout: 10 * MINUTES });
  return {
    code: result.status,
    output: `${result.stdout}\n${result.stderr}${result.error ? `\n${result.error.message}` : ""}`,
  };
}

/** `pm run <script>`: pnpm, npm and bun all accept the `run` form. */
export const runScript = (script: string) => exec(config.packageManager, ["run", script]);

function dockerAvailable(): boolean {
  return spawnSync("docker", ["info"], { stdio: "ignore" }).status === 0;
}

/** `forge create app --yes --install` with the stack's flags, in a temporary folder of its own. */
export function createProject(): void {
  if (!SKIP_DOCKER && !dockerAvailable()) {
    throw new Error("Docker isn't running. Start it, or set FORGE_SKIP_DOCKER=1 to skip only the Docker checks.");
  }
  if (!SKIP_DOCKER) removeLeftovers();
  root = mkdtempSync(join(tmpdir(), "forge-build-"));
  writeFileSync(gitHome(), "");
  mkdirSync(join(root, "xdg-config", "pnpm"), { recursive: true });
  writeFileSync(join(root, "xdg-config", "pnpm", "rc"), `minimum-release-age-exclude[]=${RELEASE_AGE_EXCLUDE}\n`);
  app = join(root, "app");
  const created = spawnSync(process.execPath, [BIN, "create", "app", "--yes", ...ARGS, "--install"], {
    cwd: root,
    encoding: "utf8",
    env: env(),
    stdio: ["ignore", "pipe", "pipe"],
    timeout: 10 * MINUTES,
  });
  if (created.status !== 0)
    throw new Error(`forge create failed (${created.status}):\n${created.stdout}\n${created.stderr}`);
}

/** Whatever createProject and the tests left: containers, volumes, images and the folder. */
export function removeProject(): void {
  if (!SKIP_DOCKER) {
    if (app && existsSync(join(app, "compose.yaml")))
      exec("docker", ["compose", "down", "--volumes", "--rmi", "local"]);
    spawnSync("docker", ["rm", "--force", "--volumes", postgresContainer], { stdio: "ignore" });
  }
  if (root) rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}

/** Containers, volumes and images left by an earlier run that was killed before afterAll (they hold ports 3000/5432). */
function removeLeftovers(): void {
  const listed = spawnSync("docker", ["compose", "ls", "--all", "--format", "json"], { encoding: "utf8" });
  for (const project of JSON.parse(listed.status === 0 ? listed.stdout || "[]" : "[]") as { Name: string }[]) {
    if (project.Name.startsWith("forgebuild"))
      spawnSync("docker", ["compose", "-p", project.Name, "down", "--volumes", "--rmi", "local"], { stdio: "ignore" });
  }
  const containers = spawnSync("docker", ["ps", "--all", "--quiet", "--filter", "name=forgebuild"], {
    encoding: "utf8",
  })
    .stdout.split("\n")
    .filter(Boolean);
  if (containers.length > 0) spawnSync("docker", ["rm", "--force", "--volumes", ...containers], { stdio: "ignore" });
}
