import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * Generate & build: `forge create app --yes --install`, then everything the plan's exit
 * criteria ask of the default stack, for real: lint, types, tests, the CI workflow's own
 * commands without secrets, Postgres + sign-up/sign-in, and the Docker image.
 *   pnpm --filter @defied/forge-cli test:build
 * Needs the network and Docker (CI: ubuntu-latest has both). FORGE_SKIP_DOCKER=1 skips
 * only the Docker parts, explicitly.
 */

const BIN = fileURLToPath(new URL("../dist/index.js", import.meta.url));
const MINUTES = 60_000;
const SKIP_DOCKER = process.env.FORGE_SKIP_DOCKER === "1";
const SECRET_VARS = ["BETTER_AUTH_SECRET", "BETTER_AUTH_URL", "DATABASE_URL"];
/**
 * Vitest mirrors Vite's env into process.env (BASE_URL="/", MODE, DEV, PROD, SSR, NODE_ENV=test).
 * None of them exist on a developer's machine or on GitHub, and Better Auth's client reads BASE_URL,
 * so child processes must not inherit them.
 */
const VITEST_VARS = new Set(["BASE_URL", "MODE", "DEV", "PROD", "SSR", "NODE_ENV", "TEST"]);
const isInjected = (key: string) => SECRET_VARS.includes(key) || VITEST_VARS.has(key) || key.startsWith("VITEST");

let root: string;
let app: string;
let server: ChildProcess | undefined;
const compose = `forgebuild${randomBytes(3).toString("hex")}`;

const gitHome = () => join(root, "gitconfig");
function env(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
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
    ...extra,
  };
}

/** pnpm/docker: .cmd shims on Windows are spawned through a shell there (constant arguments only). */
function exec(command: string, args: readonly string[], extra: Record<string, string> = {}) {
  const result = spawnSync(command, args, { cwd: app, encoding: "utf8", env: env(extra), shell: process.platform === "win32" && command === "pnpm", timeout: 10 * MINUTES });
  return { code: result.status, output: `${result.stdout}\n${result.stderr}${result.error ? `\n${result.error.message}` : ""}` };
}

function dockerAvailable(): boolean {
  return spawnSync("docker", ["info"], { stdio: "ignore" }).status === 0;
}

beforeAll(() => {
  if (!SKIP_DOCKER && !dockerAvailable()) {
    throw new Error("Docker isn't running. Start it, or set FORGE_SKIP_DOCKER=1 to skip only the Docker checks.");
  }
  if (!SKIP_DOCKER) removeLeftovers();
  root = mkdtempSync(join(tmpdir(), "forge-build-"));
  writeFileSync(gitHome(), "");
  app = join(root, "app");
  const created = spawnSync(process.execPath, [BIN, "create", "app", "--yes", "--install"], {
    cwd: root,
    encoding: "utf8",
    env: env(),
    stdio: ["ignore", "pipe", "pipe"],
    timeout: 10 * MINUTES,
  });
  if (created.status !== 0) throw new Error(`forge create failed (${created.status}):\n${created.stdout}\n${created.stderr}`);
}, 12 * MINUTES);

afterAll(async () => {
  await stopServer();
  if (!SKIP_DOCKER && app && existsSync(join(app, "compose.yaml"))) exec("docker", ["compose", "down", "--volumes", "--rmi", "local"]);
  rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}, 5 * MINUTES);

describe("default stack: repository", () => {
  it("first commit has the lockfile and .env.example, never .env", () => {
    const files = spawnSync("git", ["ls-files"], { cwd: app, encoding: "utf8", env: env() }).stdout.split("\n");
    expect(files).toContain("pnpm-lock.yaml");
    expect(files).toContain(".env.example");
    expect(files).not.toContain(".env");
  });

  it.each([["lint"], ["check-types"], ["test"]])("pnpm %s passes", (script) => {
    const result = exec("pnpm", [script]);
    expect(result.code, result.output).toBe(0);
  }, 10 * MINUTES);

  it("the CI workflow's own commands pass in a fresh clone, without .env or secrets (as on GitHub)", () => {
    // A clone has exactly what was committed: no node_modules, .next or .env. A .gitignore that dropped a source file fails here.
    const clone = join(root, "ci-clone");
    const cloned = spawnSync("git", ["clone", "--quiet", app, clone], { encoding: "utf8", env: env() });
    expect(cloned.status, cloned.stderr).toBe(0);
    expect(existsSync(join(clone, ".env"))).toBe(false);
    const workflow = readFileSync(join(clone, ".github/workflows/ci.yml"), "utf8");
    const commands = [...workflow.matchAll(/^\s+run: (.+)$/gm)].map((match) => match[1] ?? "");
    expect(commands).toHaveLength(5); // install, lint, type check, test, build: a block-scalar `run: |` would break this parser
    for (const command of commands) {
      const result = spawnSync("bash", ["-c", command], { cwd: clone, encoding: "utf8", env: env({ CI: "true" }), timeout: 10 * MINUTES });
      expect(result.status, `${command}\n${result.stdout}\n${result.stderr}`).toBe(0);
      expect(`${result.stdout}${result.stderr}`, command).not.toContain("BetterAuthError");
    }
  }, 15 * MINUTES);
});

describe.skipIf(SKIP_DOCKER)("default stack: Postgres + Better Auth", () => {
  let base = "";

  beforeAll(async () => {
    const up = exec("docker", ["compose", "up", "--detach", "--wait", "db"]);
    if (up.code !== 0) throw new Error(`docker compose up db failed:\n${up.output}`);
    const push = exec("pnpm", ["db:push"]);
    if (push.code !== 0) throw new Error(`pnpm db:push failed:\n${push.output}`);
    // The CI check builds in its own clone, so this folder needs its own production build.
    const build = exec("pnpm", ["build"]);
    if (build.code !== 0) throw new Error(`pnpm build failed:\n${build.output}`);
    const port = await freePort();
    base = `http://127.0.0.1:${port}`;
    // node + next's bin directly (no shell), so kill() stops the server on every OS. The secret comes from .env.
    server = spawn(process.execPath, [join(app, "node_modules/next/dist/bin/next"), "start", "--port", String(port)], {
      cwd: app,
      env: env({ BETTER_AUTH_URL: base }),
      stdio: ["ignore", "pipe", "pipe"],
    });
    let log = "";
    server.stdout?.on("data", (chunk: Buffer) => {
      log += chunk.toString();
    });
    server.stderr?.on("data", (chunk: Buffer) => {
      log += chunk.toString();
    });
    try {
      await waitForPage(`${base}/`, 60_000);
    } catch (error) {
      throw new Error(`${(error as Error).message}\nnext start output:\n${log}`);
    }
  }, 8 * MINUTES);

  it("serves / with the Prism stylesheet and a sign-in link", async () => {
    const html = await (await fetch(`${base}/`)).text();
    expect(html).toContain("<title>app</title>");
    expect(html).toContain('href="/sign-in"');
    const stylesheets = [...html.matchAll(/<link[^>]+rel="stylesheet"[^>]+href="([^"]+)"/g)].map((match) => match[1] ?? "");
    const css = (await Promise.all(stylesheets.map(async (href) => (await fetch(new URL(href, base))).text()))).join("\n");
    expect(css).toContain("--prism-color-primary");
  });

  it("signs up, signs in, reads the session and shows it on the home page", async () => {
    const email = `forge-${randomBytes(4).toString("hex")}@example.com`;
    const password = "correct horse battery staple";
    const signUp = await authPost(base, "sign-up/email", { name: "Forge Test", email, password });
    expect(signUp.status, await signUp.clone().text()).toBe(200);
    expect(((await signUp.json()) as { user: { email: string } }).user.email).toBe(email);

    const signIn = await authPost(base, "sign-in/email", { email, password });
    expect(signIn.status).toBe(200);
    const cookie = sessionCookie(signIn);
    expect(cookie).toContain("better-auth.session_token=");

    const session = await fetch(`${base}/api/auth/get-session`, { headers: { cookie, origin: base } });
    expect(((await session.json()) as { user: { email: string } }).user.email).toBe(email);

    const home = await (await fetch(`${base}/`, { headers: { cookie } })).text();
    expect(home).toContain("Signed in as");
    expect(home).toContain(email);

    const wrong = await authPost(base, "sign-in/email", { email, password: "not the password" });
    expect(wrong.status).toBe(401);
  });

  afterAll(stopServer);
});

describe.skipIf(SKIP_DOCKER)("default stack: Docker", () => {
  it("`docker compose up --build` from a cold start creates the tables and serves sign-up on :3000, with no secret in the image", async () => {
    // Exactly what the README says to run, with the template's own 3000:3000 mapping and a wiped database.
    expect(await portIsFree(3000), "port 3000 is taken: stop whatever uses it to run this test").toBe(true);
    exec("docker", ["compose", "down", "--volumes"]);
    const up = exec("docker", ["compose", "up", "--detach", "--build"]);
    expect(up.code, up.output).toBe(0);
    expect(up.output).not.toContain("BetterAuthError");
    const base = "http://localhost:3000"; // matches BETTER_AUTH_URL in the generated .env
    await waitForPage(`${base}/`, 3 * MINUTES);
    const signUp = await authPost(base, "sign-up/email", { name: "Docker Test", email: `docker-${randomBytes(4).toString("hex")}@example.com`, password: "correct horse battery staple" });
    expect(signUp.status, await signUp.clone().text()).toBe(200);

    const image = exec("docker", ["compose", "images", "app", "--quiet"]).output.trim().split("\n")[0] ?? "";
    const leaked = exec("docker", ["run", "--rm", "--entrypoint", "sh", image, "-c", "ls -a /app; cat /app/.env 2>/dev/null || true"]);
    expect(leaked.output).not.toMatch(/BETTER_AUTH_SECRET=\S/);
    expect(leaked.output).not.toMatch(/^\.env$/m);
  }, 15 * MINUTES);
});

function authPost(base: string, path: string, body: Record<string, string>) {
  return fetch(`${base}/api/auth/${path}`, { method: "POST", headers: { "content-type": "application/json", origin: base }, body: JSON.stringify(body) });
}

function sessionCookie(response: Response): string {
  return response.headers
    .getSetCookie()
    .map((header) => header.split(";")[0] ?? "")
    .join("; ");
}

async function stopServer(): Promise<void> {
  const running = server;
  server = undefined;
  // A process killed by a signal keeps exitCode null and sets signalCode: check both, or this waits forever.
  if (!running || running.exitCode !== null || running.signalCode !== null) return;
  // Windows keeps the folder locked until the server process has fully exited.
  const exited = new Promise((resolve) => running.once("exit", resolve));
  running.kill();
  await exited;
}

function portIsFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const probe = createServer();
    probe.once("error", () => resolve(false));
    probe.listen(port, "0.0.0.0", () => probe.close(() => resolve(true)));
  });
}

/** Containers, volumes and images left by an earlier run that was killed before afterAll (they hold ports 3000/5432). */
function removeLeftovers(): void {
  const listed = spawnSync("docker", ["compose", "ls", "--all", "--format", "json"], { encoding: "utf8" });
  if (listed.status !== 0) return;
  for (const project of JSON.parse(listed.stdout || "[]") as { Name: string }[]) {
    if (project.Name.startsWith("forgebuild")) spawnSync("docker", ["compose", "-p", project.Name, "down", "--volumes", "--rmi", "local"], { stdio: "ignore" });
  }
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      probe.close(() => (typeof address === "object" && address ? resolve(address.port) : reject(new Error("no port"))));
    });
  });
}

async function waitForPage(url: string, timeoutMs: number): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  let last: unknown;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url);
      if (response.ok) return await response.text();
      last = new Error(`HTTP ${response.status}`);
    } catch (error) {
      last = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`${url} did not respond: ${String(last)}`);
}
