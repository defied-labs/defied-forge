import { type ChildProcess, type SpawnOptions, spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { lookup } from "node:dns/promises";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer as createHttpServer, request as httpRequest } from "node:http";
import { createServer } from "node:net";
import { networkInterfaces, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { ProjectConfig, RunOptions } from "@defied-forge/stack-config";
import { PACKAGE_MANAGERS, POSTGRES_APP_ROLE_SQL, VERSIONS } from "@defied-forge/templates";
import { afterAll, beforeAll, beforeEach, describe, expect, it, onTestFinished, type RunnerTask } from "vitest";

/**
 * Generate & build, for one stack: `forge create app --yes --install $FORGE_BUILD_ARGS`, then
 * every exit criterion that applies to it, for real: lint, types, tests, the CI workflow's own
 * commands in a fresh clone without secrets, the database + sign-up/sign-in, and the Docker
 * image via `docker compose up --build`. The matrix workflows run this once per stack.
 *   pnpm --filter @defied/forge-cli test:build                       # the default stack
 *   FORGE_BUILD_ARGS="--pm bun --lint none" pnpm ... test:build      # any other stack
 * Needs the network and Docker. FORGE_SKIP_DOCKER=1 skips only the parts that need Docker.
 */

const BIN = fileURLToPath(new URL("../dist/index.js", import.meta.url));
const MINUTES = 60_000;
const SKIP_DOCKER = process.env.FORGE_SKIP_DOCKER === "1";
const PASSWORD = "correct horse battery staple";
const FAKE_GITHUB = { GITHUB_CLIENT_ID: "forge-test-client", GITHUB_CLIENT_SECRET: "forge-test-secret" };
const FAKE_GOOGLE = { GOOGLE_CLIENT_ID: "forge-test-google", GOOGLE_CLIENT_SECRET: "forge-test-google-secret" };
const ARGS = (process.env.FORGE_BUILD_ARGS ?? "").split(/\s+/).filter(Boolean);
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
const MINIMUM_RELEASE_AGE = Number(
  /^minimumReleaseAge: (\d+)$/m.exec(
    readFileSync(new URL("../../../pnpm-workspace.yaml", import.meta.url), "utf8"),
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

let root = "";
let app = "";
let server: ChildProcess | undefined;
const compose = `forgebuild${randomBytes(3).toString("hex")}`;
const postgresContainer = `${compose}-postgres`;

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
    ...releaseAge(),
    ...extra,
  };
}

/** The stack under test, resolved by the CLI itself (same defaults and rules as a user gets). */
const { config, run } = resolveStack();
const pm = PACKAGE_MANAGERS[config.packageManager];
const hasDocker = config.addons.includes("docker");
const hasAuth = config.auth === "better-auth";
const needsDockerForDb = config.database === "postgres-drizzle";
/**
 * The auth checks run only for an auth stack. A wrong `hasAuth`, a describe skipped by mistake or a renamed condition
 * would turn every one of them into a skip and the run green: in CI (generate-build, the matrix), an auth stack fails
 * unless each of them ran. Locally, `-t` filters and FORGE_SKIP_DOCKER may skip them.
 */
const AUTH_TESTS: string[] = [];
function authIt(name: string, fn: () => Promise<void> | void, timeout?: number) {
  AUTH_TESTS.push(name);
  return it.runIf(hasAuth)(name, fn, timeout);
}
const allTests = (task: RunnerTask): RunnerTask[] =>
  task.type === "test" ? [task] : "tasks" in task ? task.tasks.flatMap(allTests) : [];
// biome-ignore lint/correctness/noEmptyPattern: Vitest requires a destructuring pattern first; the suite is the second argument.
afterAll(({}, file) => {
  if (process.env.CI !== "true") return;
  expect(SKIP_DOCKER, "FORGE_SKIP_DOCKER skips the running app: never in CI").toBe(false);
  if (!hasAuth) return;
  const ran = new Set(
    allTests(file)
      .filter((task) => task.result?.state === "pass" || task.result?.state === "fail")
      .map((task) => task.name),
  );
  expect(AUTH_TESTS.length).toBeGreaterThan(10);
  expect(AUTH_TESTS.filter((name) => !ran.has(name))).toEqual([]);
});
/**
 * `exec` blocks the event loop. Past the server's 5 s keep-alive, fetch's idle connection is closed but Node hasn't seen
 * it: on Windows the next fetch reused it and failed with ECONNRESET. One turn of the loop is enough to drop it.
 */
beforeEach(() => new Promise<void>((resolve) => setImmediate(resolve)));
/** The Next.js app's folder: the repository root, or apps/web in a Turborepo. */
const webDir = config.layout === "turborepo" ? "apps/web" : "";
/** A separate API server (apps/api) and its built entry point, when the backend runs on its own. */
const apiEntry =
  config.layout === "turborepo"
    ? { hono: "dist/index.js", nestjs: "dist/main.js", next: undefined }[config.backend]
    : undefined;
let apiServer: ChildProcess | undefined;
/** GET /health on the API server: it reports the shared database when the stack has one. */
const expectedApiHealth = config.database === "none" ? { ok: true } : { ok: true, database: "up" };

function resolveStack(): { config: ProjectConfig; run: RunOptions } {
  const result = spawnSync(process.execPath, [BIN, "create", "app", "--yes", ...ARGS, "--dry-run"], {
    encoding: "utf8",
  });
  if (result.status !== 0) throw new Error(`FORGE_BUILD_ARGS rejected by the CLI:\n${result.stderr}`);
  return JSON.parse(result.stdout) as { config: ProjectConfig; run: RunOptions };
}

// The lint, Vitest, git, database and auth tests run only when the stack has them: a default that lost one would turn
// them into skips, and CI's generate-build green.
describe.runIf(ARGS.length === 0)("the default stack", () => {
  it("is every feature the tests below check: Postgres, auth, Biome, all addons, git", () => {
    expect({ config, run }).toEqual({
      config: {
        name: "app",
        layout: "single",
        backend: "next",
        ui: "prism",
        database: "postgres-drizzle",
        auth: "better-auth",
        addons: ["docker", "github-actions", "vitest", "agent-rules"],
        lint: "biome",
        packageManager: "pnpm",
      },
      run: { git: true, install: false },
    });
  });
});

/** Package managers that are .cmd shims on Windows are spawned through a shell there (constant arguments only). */
function exec(command: string, args: readonly string[], extra: Record<string, string> = {}, cwd = app) {
  const shell = process.platform === "win32" && (command === "pnpm" || command === "npm");
  const result = spawnSync(command, args, { cwd, encoding: "utf8", env: env(extra), shell, timeout: 10 * MINUTES });
  return {
    code: result.status,
    output: `${result.stdout}\n${result.stderr}${result.error ? `\n${result.error.message}` : ""}`,
  };
}

/** `pm run <script>`: pnpm, npm and bun all accept the `run` form. */
const runScript = (script: string) => exec(config.packageManager, ["run", script]);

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
}, 12 * MINUTES);

afterAll(async () => {
  await stopServer();
  await stopProcess(apiServer);
  if (!SKIP_DOCKER) {
    if (app && existsSync(join(app, "compose.yaml")))
      exec("docker", ["compose", "down", "--volumes", "--rmi", "local"]);
    spawnSync("docker", ["rm", "--force", "--volumes", postgresContainer], { stdio: "ignore" });
  }
  if (root) rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}, 5 * MINUTES);

describe(`${JSON.stringify(config)}: repository`, () => {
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
});

describe.skipIf(SKIP_DOCKER && needsDockerForDb)(`${JSON.stringify(config)}: running app`, () => {
  let base = "";
  // next start's output: verification emails land here (no RESEND_API_KEY: the console sender).
  let serverLog = "";

  /** The verification link the console sender printed for `email`, waiting for after() to send it. */
  async function verificationLink(email: string, log: () => string = () => serverLog): Promise<string> {
    for (let attempt = 0; attempt < 40; attempt++) {
      const block = log().split(`Email to ${email} `)[1];
      const link = block && /https?:\/\/\S+\/api\/auth\/verify-email\?token=\S+/.exec(block)?.[0];
      if (link) return link;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    throw new Error(`no verification email for ${email} in the server log:\n${log().slice(-3000)}`);
  }

  /** Signs up, opens the emailed link (it signs no one in), then signs in with `headers`. Returns the session cookie. */
  async function signUpVerified(email: string, headers: Record<string, string>, name = "Forge Test") {
    const signUp = await authPost(base, "sign-up/email", { name, email, password: PASSWORD }, headers);
    expect(signUp.status, await signUp.clone().text()).toBe(200);
    const opened = await fetch(await verificationLink(email), { redirect: "manual", headers });
    expect(opened.status, await opened.clone().text()).toBe(302);
    const signIn = await authPost(base, "sign-in/email", { email, password: PASSWORD }, headers);
    expect(signIn.status, await signIn.clone().text()).toBe(200);
    return sessionCookie(signIn);
  }

  beforeAll(async () => {
    await startDatabase();
    if (config.database !== "none") {
      const push = runScript("db:migrate");
      if (push.code !== 0) throw new Error(`db:migrate failed:\n${push.output}`);
    }
    // The CI check builds in its own clone, so this folder needs its own production build.
    const build = runScript("build");
    if (build.code !== 0) throw new Error(`build failed:\n${build.output}`);
    // The API server first: the web app calls it (API_URL) while rendering its home page.
    const apiUrl = apiEntry === undefined ? undefined : await startApi();
    const port = await freePort();
    base = `http://127.0.0.1:${port}`;
    // node + next's bin directly (no shell), so kill() stops the server on every OS. Secrets come from the root .env.
    server = spawnNext(["start", "--port", String(port)], {
      cwd: join(app, webDir),
      // Fake GitHub credentials (Google left unset): proves the OAuth wiring without a real app or the network.
      env: env({ BETTER_AUTH_URL: base, ...FAKE_GITHUB, ...(apiUrl ? { API_URL: apiUrl } : {}) }),
      stdio: ["ignore", "pipe", "pipe"],
    });
    server.stdout?.on("data", (chunk: Buffer) => {
      serverLog += chunk.toString();
    });
    server.stderr?.on("data", (chunk: Buffer) => {
      serverLog += chunk.toString();
    });
    try {
      await waitForPage(`${base}/`, 60_000);
    } catch (error) {
      throw new Error(`${(error as Error).message}\nnext start output:\n${serverLog}`);
    }
  }, 10 * MINUTES);

  // compose's superuser used to be postgres/postgres in every project: anyone who reached the port could log in.
  it.runIf(hasDocker && config.database === "postgres-drizzle")(
    "the compose superuser takes the random password the CLI wrote to .env, not 'postgres'",
    () => {
      const password = /^POSTGRES_PASSWORD=(\S+)$/m.exec(readFileSync(join(app, ".env"), "utf8"))?.[1] ?? "";
      expect(password.length).toBeGreaterThanOrEqual(40);
      // From another container, as the published port is reached: inside the db container the image trusts its own
      // socket and loopback without a password.
      const login = (candidate: string) =>
        exec("docker", [
          "compose",
          "run",
          "--rm",
          "--no-deps",
          "-T",
          "-e",
          `PGPASSWORD=${candidate}`,
          "db",
          "psql",
          "-h",
          "db",
          "-U",
          "postgres",
          "-d",
          "app",
          "-tAc",
          "select 1",
        ]);
      const refused = login("postgres");
      expect(refused.code, refused.output).not.toBe(0);
      expect(refused.output).toContain("password authentication failed");
      const allowed = login(password);
      expect(allowed.code, allowed.output).toBe(0);
    },
  );

  it("sends the security headers and no X-Powered-By", async () => {
    const response = await fetch(`${base}/`);
    expect(response.headers.get("x-powered-by")).toBeNull();
    expect(response.headers.get("x-frame-options")).toBe("DENY");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("referrer-policy")).toBe("strict-origin-when-cross-origin");
    expect(response.headers.get("content-security-policy")).toBe("frame-ancestors 'none'");
    // `next start`: a production build.
    expect(response.headers.get("strict-transport-security")).toBe("max-age=63072000; includeSubDomains");
  });

  it(`serves / with the ${config.ui} stylesheet`, async () => {
    const html = await (await fetch(`${base}/`)).text();
    expect(html).toContain("<title>app</title>");
    if (hasAuth) expect(html).toContain('href="/sign-in"');
    const stylesheets = [...html.matchAll(/<link[^>]+rel="stylesheet"[^>]+href="([^"]+)"/g)].map(
      (match) => match[1] ?? "",
    );
    const css = (await Promise.all(stylesheets.map(async (href) => (await fetch(new URL(href, base))).text()))).join(
      "\n",
    );
    // A variable only the selected library's theme defines (Prism tokens / the shadcn theme in globals.css).
    expect(css).toContain(config.ui === "prism" ? "--prism-color-primary" : "--primary:");
    if (config.ui === "shadcn") expect(css).not.toContain("--prism-color-primary");
  });

  it.runIf(apiEntry === undefined)(`the ${config.backend} API inside the web app answers GET /api/health`, async () => {
    const response = await fetch(`${base}/api/health`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
  });

  it.runIf(apiEntry !== undefined)(
    `the ${config.backend} server in apps/api reports itself (and the shared database) healthy`,
    async () => {
      const response = await fetch(`${apiBase}/health`);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual(expectedApiHealth);
      // Express (under NestJS) sends X-Powered-By by default: it names the framework to every scanner.
      expect(response.headers.get("x-powered-by")).toBeNull();
    },
  );

  // `dev` (tsx watch, nest start --watch) runs without NODE_ENV: the API must not be reachable from the network then.
  it.runIf(apiEntry !== undefined)(
    "the API server outside production answers on localhost and 127.0.0.1, and not on this machine's network address",
    async () => {
      const lan = Object.values(networkInterfaces())
        .flat()
        .find((address) => address?.family === "IPv4" && !address.internal)?.address;
      if (process.env.CI) expect(lan).toBeDefined();
      const port = await freePort();
      const local = spawn(process.execPath, [apiEntry ?? ""], {
        cwd: join(app, "apps/api"),
        env: env({ API_PORT: String(port) }),
        stdio: ["ignore", "pipe", "pipe"],
      });
      let log = "";
      local.stdout?.on("data", (chunk: Buffer) => {
        log += chunk.toString();
      });
      local.stderr?.on("data", (chunk: Buffer) => {
        log += chunk.toString();
      });
      try {
        await waitForPage(`http://localhost:${port}/health`, 60_000).catch((error: Error) => {
          throw new Error(`${error.message}\napi output:\n${log}`);
        });
        // Where the web app's fetch("http://localhost:4000") goes in a container without IPv6.
        expect((await fetch(`http://127.0.0.1:${port}/health`)).status, log).toBe(200);
        if (lan) {
          const reached = await fetch(`http://${lan}:${port}/health`, { signal: AbortSignal.timeout(5000) }).then(
            (response) => `answered ${response.status}`,
            () => "refused",
          );
          expect(reached, log).toBe("refused");
        }
      } finally {
        await stopProcessTree(local);
      }
    },
  );

  // Heroku, Cloud Run and Railway inject PORT and route only to it; in development PORT is the web app's.
  it.runIf(apiEntry !== undefined)(
    "in production with no API_PORT the API server takes the PORT its host injects",
    async () => {
      const port = await freePort();
      const hosted = spawn(process.execPath, [apiEntry ?? ""], {
        cwd: join(app, "apps/api"),
        // Empty, not unset: the root .env's API_PORT=4000 would fill an unset one.
        env: env({ API_PORT: "", PORT: String(port), NODE_ENV: "production" }),
        stdio: ["ignore", "pipe", "pipe"],
      });
      let log = "";
      hosted.stdout?.on("data", (chunk: Buffer) => {
        log += chunk.toString();
      });
      hosted.stderr?.on("data", (chunk: Buffer) => {
        log += chunk.toString();
      });
      try {
        await waitForPage(`http://127.0.0.1:${port}/health`, 60_000).catch((error: Error) => {
          throw new Error(`${error.message}\napi output:\n${log}`);
        });
      } finally {
        await stopProcessTree(hosted);
      }
    },
  );

  it.runIf(apiEntry !== undefined)(
    "the web app reaches the API server (API_URL) and shows it up on the home page",
    async () => {
      const home = await (await fetch(`${base}/`)).text();
      expect(home).toContain('data-api-status="up"');
    },
  );

  authIt("signs up, verifies the email from the link, signs in, reads the session and shows it", async () => {
    const email = `forge-${randomBytes(4).toString("hex")}@example.com`;
    const headers = { "x-forwarded-for": "198.18.6.1" };
    // The callbackURL the sign-up form sends (VERIFIED_URL in use-auth-form.ts).
    const signUp = await authPost(
      base,
      "sign-up/email",
      { name: "Forge Test", email, password: PASSWORD, callbackURL: "/sign-in?verified=1" },
      headers,
    );
    expect(signUp.status, await signUp.clone().text()).toBe(200);
    // Not signed in until the email is verified.
    expect(await signUp.json()).toMatchObject({ token: null, user: { email, emailVerified: false } });
    expect(sessionCookie(signUp)).not.toContain("session_token=");

    const early = await authPost(base, "sign-in/email", { email, password: PASSWORD }, headers);
    expect(early.status).toBe(403);
    expect(await early.json()).toMatchObject({ code: "EMAIL_NOT_VERIFIED" });

    // The link (console sender: the server log) verifies, then goes to the sign-in page. It signs no one in: a link
    // an attacker mails to a victim would otherwise sign the victim into the attacker's account (login CSRF). The
    // refused sign-in mailed nothing (sendOnSignIn off: new links only from the limited resend endpoint).
    const link = await verificationLink(email);
    await new Promise((resolve) => setTimeout(resolve, 2000));
    expect(serverLog.split(`Email to ${email} `)).toHaveLength(2);
    const opened = await fetch(link, { redirect: "manual", headers });
    expect(opened.status).toBe(302);
    expect(opened.headers.get("location")).toBe("/sign-in?verified=1");
    expect(sessionCookie(opened)).not.toContain("session_token=");

    const signIn = await authPost(base, "sign-in/email", { email, password: PASSWORD }, headers);
    expect(signIn.status).toBe(200);
    const cookie = sessionCookie(signIn);
    const session = await fetch(`${base}/api/auth/get-session`, { headers: { cookie, origin: base } });
    expect(await session.json()).toMatchObject({ user: { email, emailVerified: true } });
    const home = await (await fetch(`${base}/`, { headers: { cookie } })).text();
    expect(home).toContain("Signed in as");
    expect(home).toContain(email);

    const wrong = await authPost(base, "sign-in/email", { email, password: "not the password" }, headers);
    expect(wrong.status).toBe(401);
  });

  // Sign-up used to answer 422 "already exists": anyone could test which emails have an account.
  authIt("sign-up answers the same for an email that already has an account, and mails it nothing", async () => {
    const email = `forge-${randomBytes(4).toString("hex")}@example.com`;
    const first = await authPost(
      base,
      "sign-up/email",
      { name: "A", email, password: PASSWORD },
      {
        "x-forwarded-for": "198.18.6.2",
      },
    );
    const again = await authPost(
      base,
      "sign-up/email",
      { name: "A", email, password: "another password 123" },
      {
        "x-forwarded-for": "198.18.6.3",
      },
    );
    expect([first.status, again.status]).toEqual([200, 200]);
    type SignUpBody = { token: unknown; user: Record<string, unknown> };
    const shape = (body: SignUpBody) => ({
      token: body.token,
      user: Object.keys(body.user).sort(),
      email: body.user.email,
      emailVerified: body.user.emailVerified,
    });
    expect(shape((await again.json()) as SignUpBody)).toEqual(shape((await first.json()) as SignUpBody));
    await verificationLink(email);
    await new Promise((resolve) => setTimeout(resolve, 2000));
    expect(serverLog.split(`Email to ${email} `)).toHaveLength(2);
  });

  authIt("a made-up or tampered verification link signs no one in", async () => {
    const email = `forge-${randomBytes(4).toString("hex")}@example.com`;
    await authPost(
      base,
      "sign-up/email",
      { name: "T", email, password: PASSWORD, callbackURL: "/sign-in?verified=1" },
      { "x-forwarded-for": "198.18.6.4" },
    );
    const link = await verificationLink(email);
    for (const forged of [
      `${base}/api/auth/verify-email?token=made-up&callbackURL=%2Fsign-in%3Fverified%3D1`,
      link.replace(/token=./, "token=x"),
    ]) {
      const opened = await fetch(forged, { redirect: "manual" });
      expect(opened.status, forged).toBe(302);
      // The sign-in page gets the error code next to verified=1 (the contract for the "check your inbox" screens).
      expect(opened.headers.get("location"), forged).toMatch(/^\/sign-in\?verified=1&error=[A-Z_]+$/);
      expect(sessionCookie(opened)).not.toContain("session_token=");
    }
  });

  // The resend endpoint takes any email without a session: it mails whoever owns it, so it's limited hard.
  authIt(
    "resending a link answers the same for any email and is limited to 3 per 10 minutes",
    async () => {
      const email = `forge-${randomBytes(4).toString("hex")}@example.com`;
      await authPost(
        base,
        "sign-up/email",
        { name: "R", email, password: PASSWORD },
        { "x-forwarded-for": "198.18.6.5" },
      );
      await verificationLink(email);
      const headers = { "x-forwarded-for": "198.18.6.6" };
      const resend = (address: string) =>
        authPost(base, "send-verification-email", { email: address, callbackURL: "/" }, headers);
      const unknown = await resend(`nobody-${randomBytes(4).toString("hex")}@example.com`);
      const known = await resend(email);
      expect([unknown.status, known.status]).toEqual([200, 200]);
      expect(await unknown.json()).toEqual(await known.json());
      for (let attempt = 0; attempt < 40 && serverLog.split(`Email to ${email} `).length < 3; attempt++) {
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
      expect(serverLog.split(`Email to ${email} `)).toHaveLength(3);
      expect((await resend(email)).status).toBe(200);
      expect((await resend(email)).status).toBe(429);
      // Better Auth's own default (3 per minute) would let it through again by now: this rule's window is 10 minutes.
      await new Promise((resolve) => setTimeout(resolve, 61_000));
      expect((await resend(email)).status).toBe(429);
      // Sign-up + 2 resends = 3 emails to this address in 10 minutes (EMAIL_LIMITS.perAddress). Another IP gets the
      // same 200, but the address gets no 4th email: changing IPs doesn't flood one inbox.
      const other = await authPost(
        base,
        "send-verification-email",
        { email, callbackURL: "/sign-in?verified=1" },
        { "x-forwarded-for": "198.18.6.7" },
      );
      expect(other.status).toBe(200);
      await new Promise((resolve) => setTimeout(resolve, 2000));
      expect(serverLog.split(`Email to ${email} `)).toHaveLength(4);
      expect(serverLog).toContain("Verification email not sent: the limit for this address");
    },
    3 * MINUTES,
  );

  authIt("next start says verification links go to the log when RESEND_API_KEY isn't set", () => {
    expect(serverLog).toContain("RESEND_API_KEY isn't set: verification links are printed to this server log");
  });

  // Submitted before the page's JS loads (slow network, Enter pressed early), a form without method="post" is a GET:
  // the password lands in the URL, the browser history and every proxy/CDN access log.
  authIt("the server-rendered sign-in and sign-up forms never submit the password as a GET", async () => {
    for (const page of ["sign-in", "sign-up"]) {
      const html = await (await fetch(`${base}/${page}`)).text();
      const forms = html.match(/<form\b[^>]*>[\s\S]*?<\/form>/g) ?? [];
      expect(
        forms.some((form) => form.includes('type="password"')),
        page,
      ).toBe(true);
      for (const form of forms) expect(form.match(/^<form\b[^>]*>/)?.[0], page).toMatch(/\bmethod="post"/);
      // What that early submit does: a POST to the page itself, which just renders it again (the body is ignored).
      const early = await fetch(`${base}/${page}`, {
        method: "POST",
        // Exactly what a browser sends for a form (fetch would add ";charset=UTF-8", which Next treats differently).
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ email: "a@example.com", password: "correct horse battery staple" }).toString(),
      });
      expect(early.status, page).toBe(200);
    }
  });

  authIt("OAuth: a configured provider sends you to its authorize URL, an unconfigured one stays off", async () => {
    const github = await authPost(base, "sign-in/social", { provider: "github", callbackURL: "/" });
    expect(github.status, await github.clone().text()).toBe(200);
    const { url } = (await github.json()) as { url: string };
    const authorize = new URL(url);
    expect(`${authorize.origin}${authorize.pathname}`).toBe("https://github.com/login/oauth/authorize");
    expect(authorize.searchParams.get("client_id")).toBe(FAKE_GITHUB.GITHUB_CLIENT_ID);
    expect(authorize.searchParams.get("redirect_uri")).toBe(`${base}/api/auth/callback/github`);

    const google = await authPost(base, "sign-in/social", { provider: "google", callbackURL: "/" });
    expect(google.ok).toBe(false);

    // React separates the two text nodes with <!-- -->: "Continue with <!-- -->GitHub".
    const signIn = (await (await fetch(`${base}/sign-in`)).text()).replaceAll("<!-- -->", "");
    expect(signIn).toContain("Continue with GitHub");
    expect(signIn).not.toContain("Continue with Google");
  });

  // Better Auth's own email check has no length limit, and the email is copied into every OAuth state row.
  authIt("sign-up refuses an email over 254 characters (422) and accepts 254", async () => {
    const email = (length: number) => `${randomBytes(4).toString("hex")}${"a".repeat(length - 20)}@example.com`;
    const body = (address: string) => ({ name: "Long", email: address, password: "correct horse battery staple" });
    const headers = { "x-forwarded-for": "198.18.5.1" };
    const long = await authPost(base, "sign-up/email", body(email(255)), headers);
    expect(long.status, await long.clone().text()).toBe(422);
    expect(await long.text()).toContain("email is longer than 254 characters");
    const exact = await authPost(base, "sign-up/email", body(email(254)), headers);
    expect(exact.status, await exact.clone().text()).toBe(200);
  });

  // Better Auth logs a refused callbackURL in full before any hook: bodies over 16 KB never reach it. No login needed.
  authIt(
    "auth requests with a body over 16 KB are refused (413), chunked or not, before Better Auth sees them",
    async () => {
      const big = JSON.stringify({ callbackURL: `/${"a".repeat(20_000)}` });
      const headers = { "content-type": "application/json", origin: base, "x-forwarded-for": "198.18.5.2" };
      const fixed = await fetch(`${base}/api/auth/sign-out`, { method: "POST", headers, body: big });
      expect(fixed.status, await fixed.clone().text()).toBe(413);
      // No Content-Length: the body arrives in chunks and is counted as it comes.
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(big));
          controller.close();
        },
      });
      const chunked = await fetch(`${base}/api/auth/sign-out`, {
        method: "POST",
        headers,
        body: stream,
        duplex: "half",
      } as RequestInit);
      expect(chunked.status, await chunked.clone().text()).toBe(413);
      // An ordinary request still goes through (no session: Better Auth answers itself).
      const small = await fetch(`${base}/api/auth/sign-out`, { method: "POST", headers, body: "{}" });
      expect(small.status).not.toBe(413);
    },
  );

  // Every sign-in stores the User-Agent header in its session row, and expired sessions are never deleted.
  authIt("a session keeps at most 512 characters of the User-Agent", async () => {
    const email = `forge-${randomBytes(4).toString("hex")}@example.com`;
    const userAgent = `Forge/${"u".repeat(15_000)}`;
    // The session is created when the emailed link is opened: that request carries the User-Agent.
    await signUpVerified(email, { "x-forwarded-for": "198.18.5.3", "user-agent": userAgent }, "Agent");
    const stored = sqlScalar(
      `select length(s.user_agent) from session s join "user" u on u.id = s.user_id where u.email = '${email}'`,
    );
    expect(Number(stored)).toBe(512);
  });

  // Starting an OAuth flow stores the request in a verification row for 10 minutes, with no account needed.
  authIt("starting OAuth refuses additionalData and an oversized body (422) and stores nothing for them", async () => {
    const before = Number(sqlScalar("select count(*) from verification"));
    const refused: Record<string, unknown>[] = [
      { provider: "github", callbackURL: "/", additionalData: { note: "x" } },
      { provider: "github", callbackURL: `/${"a".repeat(5000)}` },
      { provider: "github", callbackURL: "/", scopes: Array.from({ length: 500 }, (_, i) => `scope-${i}`) },
    ];
    for (const [i, body] of refused.entries()) {
      const response = await authPost(base, "sign-in/social", body, { "x-forwarded-for": `198.18.4.${1 + i}` });
      expect(response.status, await response.clone().text()).toBe(422);
    }
    expect(Number(sqlScalar("select count(*) from verification"))).toBe(before);
    // What the app's own pages send still starts the flow (and stores its state).
    const ok = await authPost(
      base,
      "sign-in/social",
      { provider: "github", callbackURL: "/" },
      { "x-forwarded-for": "198.18.4.9" },
    );
    expect(ok.status, await ok.clone().text()).toBe(200);
    expect(Number(sqlScalar("select count(*) from verification"))).toBe(before + 1);
  });

  authIt("rate limiting blocks a burst of sign-ins and keeps its counters in the database (rate_limit)", async () => {
    // A client IP of its own (the local .env names x-forwarded-for), so earlier tests don't share its counter.
    const ip = `203.0.113.${1 + ((randomBytes(1)[0] ?? 0) % 254)}`;
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 5; attempt++) {
      const response = await authPost(
        base,
        "sign-in/email",
        { email: "nobody@example.com", password: "not the password" },
        { "x-forwarded-for": ip },
      );
      statuses.push(response.status);
    }
    // Better Auth allows 3 sign-in attempts per 10 seconds per IP.
    expect(statuses).toContain(429);
    expect(Number(sqlScalar("select count(*) from rate_limit"))).toBeGreaterThan(0);
  });

  // drizzle-kit migrate and the app run as `app`: it owns the database and its tables, and is no superuser.
  it.runIf(config.database === "postgres-drizzle")("the app connects to Postgres as a role without superuser", () => {
    expect(sqlScalar("select rolsuper from pg_roles where rolname = 'app'")).toBe("f");
    expect(sqlScalar("select datdba::regrole::text from pg_database where datname = 'app'")).toBe("app");
    if (hasAuth) expect(sqlScalar("select tableowner from pg_tables where tablename = 'user'")).toBe("app");
  });

  // Better Auth's limiter runs before routing: without the path rule, each made-up path wrote a counter row.
  authIt("a request to an unknown /api/auth path writes no rate-limit counter", async () => {
    const before = Number(sqlScalar("select count(*) from rate_limit"));
    for (let i = 0; i < 3; i++) {
      const response = await authPost(
        base,
        `forge-nope-${randomBytes(4).toString("hex")}`,
        {},
        {
          "x-forwarded-for": `198.18.0.${1 + i}`,
        },
      );
      expect(response.status).toBe(404);
    }
    expect(Number(sqlScalar("select count(*) from rate_limit"))).toBe(before);
  });

  // Path parameters: a counter row per made-up value. The reset link's token is never counted, a callback only for
  // a provider that is turned on (GitHub here; Google is off).
  authIt("made-up OAuth callbacks and reset-link tokens write no rate-limit counter", async () => {
    const before = Number(sqlScalar("select count(*) from rate_limit"));
    const random = () => randomBytes(6).toString("hex");
    // Each reached Better Auth (its redirects, not Next's 404): no row because of the rule, not because of routing.
    const requests: [string, number][] = [
      [`callback/${random()}`, 302],
      ["callback/google", 302],
      [`reset-password/${random()}?callbackURL=/`, 302],
    ];
    for (const [i, [path, status]] of requests.entries()) {
      const response = await fetch(`${base}/api/auth/${path}`, {
        redirect: "manual",
        headers: { "x-forwarded-for": `198.18.2.${1 + i}` },
      });
      expect(response.status, path).toBe(status);
    }
    expect(Number(sqlScalar("select count(*) from rate_limit"))).toBe(before);
    // The callback of the provider that is on is still limited.
    const github = await fetch(`${base}/api/auth/callback/github`, {
      redirect: "manual",
      headers: { "x-forwarded-for": "198.18.2.9" },
    });
    expect(github.status).toBe(302);
    expect(Number(sqlScalar("select count(*) from rate_limit"))).toBe(before + 1);
  });

  authIt("sign-up refuses a name over 100 characters (422) and accepts 100", async () => {
    const body = (name: string) => ({
      name,
      email: `forge-${randomBytes(4).toString("hex")}@example.com`,
      password: "correct horse battery staple",
    });
    const headers = { "x-forwarded-for": "198.18.1.1" };
    const long = await authPost(base, "sign-up/email", body("n".repeat(101)), headers);
    expect(long.status, await long.clone().text()).toBe(422);
    expect(await long.text()).toContain("name is longer than 100 characters");
    const exact = await authPost(base, "sign-up/email", body("n".repeat(100)), headers);
    expect(exact.status, await exact.clone().text()).toBe(200);
  });

  authIt("production trusts only BETTER_AUTH_URL: a localhost origin on another port is refused", async () => {
    const response = await authPost(
      base,
      "sign-up/email",
      {
        name: "Forge Test",
        email: `forge-${randomBytes(4).toString("hex")}@example.com`,
        password: "long password 1",
      },
      { origin: "http://localhost:3101", "x-forwarded-for": "203.0.113.250" },
    );
    expect(response.status).toBe(403);
    expect(await response.text()).toContain("Invalid origin");
  });

  authIt(
    "development: `dev --port` on a port other than BETTER_AUTH_URL's signs up; any other origin is still refused",
    async () => {
      // The user's case: .env says http://localhost:3000 and the app runs elsewhere (3000 taken, `dev --port 3101`).
      expect(readFileSync(join(app, ".env"), "utf8")).toMatch(/^BETTER_AUTH_URL=http:\/\/localhost:3000$/m);
      const port = await freePort();
      expect(port).not.toBe(3000);
      const devBase = `http://127.0.0.1:${port}`;
      const dev = spawnNext([...devScriptArgs(), "--port", String(port)], {
        cwd: join(app, webDir),
        env: env(FAKE_GITHUB),
        stdio: ["ignore", "pipe", "pipe"],
      });
      let log = "";
      const append = (chunk: Buffer) => {
        log += chunk.toString();
      };
      dev.stdout?.on("data", append);
      dev.stderr?.on("data", append);
      const signUp = (origin: string) =>
        authPost(
          devBase,
          "sign-up/email",
          {
            name: "Forge Dev",
            email: `forge-${randomBytes(4).toString("hex")}@example.com`,
            password: "long password 1",
          },
          { origin },
        );
      try {
        await waitForPage(`${devBase}/api/auth/ok`, 3 * MINUTES).catch((error: Error) => {
          throw new Error(`${error.message}\nnext dev output:\n${log}`);
        });
        const local = await signUp(`http://localhost:${port}`);
        expect(local.status, `${await local.clone().text()}\nnext dev output:\n${log}`).toBe(200);
        // OAuth comes back to this dev server, not to BETTER_AUTH_URL's :3000, and the log says what to register.
        const github = await authPost(
          devBase,
          "sign-in/social",
          { provider: "github", callbackURL: "/" },
          { origin: `http://localhost:${port}` },
        );
        expect(github.status, `${await github.clone().text()}\nnext dev output:\n${log}`).toBe(200);
        const { url } = (await github.json()) as { url: string };
        const callback = `http://localhost:${port}/api/auth/callback/github`;
        expect(new URL(url).searchParams.get("redirect_uri")).toBe(callback);
        expect(log).toContain(callback);
        // Only the dev server's own origin: not a foreign host, not a host that merely starts with "localhost", and
        // not another localhost port (a page there must not be able to sign you in or out).
        for (const origin of [
          `http://evil.example:${port}`,
          `http://localhost.evil.example:${port}`,
          `http://localhost:${port + 1}`,
        ]) {
          const foreign = await signUp(origin);
          expect(foreign.status, origin).toBe(403);
          expect(await foreign.text(), origin).toContain("Invalid origin");
        }
      } finally {
        await stopProcessTree(dev);
      }
    },
    6 * MINUTES,
  );

  it(
    "`next dev` under an AI coding agent writes no rules of its own (agentRules: false)",
    async () => {
      // Next 16 writes AGENTS.md into the app when @vercel/detect-agent sees an agent (AI_AGENT, CLAUDECODE...). With
      // the agent-rules addon the project ships its own at the root: Next must leave it (and CLAUDE.md) as generated.
      const ruleFiles = [...new Set([app, join(app, webDir)])].flatMap((dir) =>
        ["AGENTS.md", "CLAUDE.md"].map((name) => join(dir, name)),
      );
      const read = (file: string) => (existsSync(file) ? readFileSync(file, "utf8") : null);
      const before = ruleFiles.map(read);
      expect(before.filter((content) => content !== null)).toHaveLength(config.addons.includes("agent-rules") ? 2 : 0);
      const port = await freePort();
      const dev = spawnNext([...devScriptArgs(), "--port", String(port)], {
        cwd: join(app, webDir),
        env: env({ AI_AGENT: "forge-test" }),
        stdio: ["ignore", "pipe", "pipe"],
      });
      let log = "";
      const append = (chunk: Buffer) => {
        log += chunk.toString();
      };
      dev.stdout?.on("data", append);
      dev.stderr?.on("data", append);
      try {
        // The rules are written at startup, before the first request is served. localhost, not 127.0.0.1: without auth,
        // dev listens on one loopback address only, ::1 on many Linux machines.
        await waitForPage(`http://localhost:${port}/`, 3 * MINUTES).catch((error: Error) => {
          throw new Error(`${error.message}\nnext dev output:\n${log}`);
        });
        expect(ruleFiles.map(read), `next dev output:\n${log}`).toEqual(before);
        expect(log).not.toContain("for AI agents");
      } finally {
        await stopProcessTree(dev);
      }
    },
    6 * MINUTES,
  );

  // next dev listens on every interface by default, with rate limiting and the auth checks off: anyone on the same
  // network (a café, a conference) could reach it. The generated `dev` script keeps it on this machine.
  it(
    "the `dev` script's server answers on localhost and not on this machine's network address",
    async () => {
      const scripts = JSON.parse(readFileSync(join(app, webDir, "package.json"), "utf8")).scripts as Record<
        string,
        string
      >;
      const [bin, command, ...args] = (scripts.dev ?? "").split(" ");
      expect([bin, command]).toEqual(["next", "dev"]);
      const lan = Object.values(networkInterfaces())
        .flat()
        .find((address) => address?.family === "IPv4" && !address.internal)?.address;
      // GitHub's runners always have one: without it the second half would prove nothing.
      if (process.env.CI) expect(lan).toBeDefined();
      const port = await freePort();
      const dev = spawnNext([command ?? "dev", ...args, "--port", String(port)], {
        cwd: join(app, webDir),
        env: env(),
        stdio: ["ignore", "pipe", "pipe"],
      });
      let log = "";
      const append = (chunk: Buffer) => {
        log += chunk.toString();
      };
      dev.stdout?.on("data", append);
      dev.stderr?.on("data", append);
      try {
        await waitForPage(`http://localhost:${port}/`, 3 * MINUTES).catch((error: Error) => {
          throw new Error(`${error.message}\nnext dev output:\n${log}`);
        });
        if (lan) {
          const reached = await fetch(`http://${lan}:${port}/`, { signal: AbortSignal.timeout(5000) }).then(
            (response) => `answered ${response.status}`,
            () => "refused",
          );
          expect(reached, `http://${lan}:${port}/\nnext dev output:\n${log}`).toBe("refused");
        }
        // A tunnel or proxy in front of it (rate limiting is off under dev): auth answers this machine's browser only.
        if (hasAuth) {
          const status = (headers: Record<string, string>) => rawGet(port, "/api/auth/ok", headers);
          expect(await status({}), log).toBe(200);
          for (const headers of <Record<string, string>[]>[
            { host: "abc.trycloudflare.com" },
            { "x-forwarded-host": "abc.ngrok.app" },
            { "x-forwarded-for": "203.0.113.9" },
            { "cf-connecting-ip": "203.0.113.9" },
          ]) {
            expect(await status(headers), JSON.stringify(headers)).toBe(403);
          }
          // Both loopback addresses lead to this server: instrumentation holds the one Next isn't on and forwards it.
          for (const host of (await hasIPv6Loopback()) ? ["127.0.0.1", "[::1]"] : ["127.0.0.1"]) {
            const response = await fetch(`http://${host}:${port}/api/auth/ok`, { signal: AbortSignal.timeout(30_000) });
            expect(response.status, `${host}\nnext dev output:\n${log}`).toBe(200);
          }
        }
      } finally {
        await stopProcessTree(dev);
      }
    },
    6 * MINUTES,
  );

  // A local process on the loopback address next dev isn't on would get OAuth callbacks and verification links from
  // browsers that resolve localhost there: the auth app's dev server stops instead.
  authIt(
    "the `dev` script stops when another process listens on the other loopback address of its port",
    async () => {
      if (!(await hasIPv6Loopback())) {
        if (process.env.CI) throw new Error("No IPv6 loopback on this runner: the guard can't be tested.");
        return;
      }
      const port = await freePort();
      const { family } = await lookup("localhost");
      const other = family === 6 ? "127.0.0.1" : "::1";
      const squatter = spawn(
        process.execPath,
        [
          "-e",
          `require("node:net").createServer().listen({ host: "${other}", port: ${port} }, () => console.log("up"))`,
        ],
        { stdio: ["ignore", "pipe", "inherit"] },
      );
      try {
        await new Promise((resolve) => squatter.stdout?.once("data", resolve));
        const { code, log } = await devUntilExit(devScriptArgs(), port);
        expect(code, log).toBe(1);
        expect(log).toContain(
          `next dev: another process is listening on ${family === 6 ? other : `[${other}]`}:${port}`,
        );
      } finally {
        squatter.kill();
      }
    },
    6 * MINUTES,
  );

  // Rate limiting is off under dev, and a client on the network can send Host: localhost and X-Forwarded-For:
  // 127.0.0.1: only where the server listens tells. With auth, dev refuses every interface (-H 0.0.0.0, plain next dev).
  authIt(
    "the auth app's dev server stops when it listens beyond this machine",
    async () => {
      for (const host of [["-H", "0.0.0.0"], []]) {
        const port = await freePort();
        const { code, log } = await devUntilExit(["dev", ...host], port);
        expect(code, `next dev ${host.join(" ")}\n${log}`).toBe(1);
        expect(log).toContain("next dev listens beyond this machine (every interface)");
      }
    },
    10 * MINUTES,
  );

  authIt(
    "production: OAuth callbacks use BETTER_AUTH_URL, whatever port the server runs on",
    async () => {
      const port = await freePort();
      const configured = "http://localhost:3000";
      const server = startNext(port, { BETTER_AUTH_URL: configured, ...FAKE_GITHUB });
      try {
        await waitForPage(`http://127.0.0.1:${port}/`, 60_000).catch((error: Error) => {
          throw new Error(`${error.message}\nnext start output:\n${server.log()}`);
        });
        const github = await authPost(
          `http://127.0.0.1:${port}`,
          "sign-in/social",
          { provider: "github", callbackURL: "/" },
          { origin: configured, "x-forwarded-for": "198.18.3.1" },
        );
        expect(github.status, `${await github.clone().text()}\n${server.log()}`).toBe(200);
        const { url } = (await github.json()) as { url: string };
        expect(new URL(url).searchParams.get("redirect_uri")).toBe(`${configured}/api/auth/callback/github`);
        expect(server.log()).not.toContain("/api/auth/callback/");
      } finally {
        await stopProcessTree(server.process);
      }
    },
    3 * MINUTES,
  );

  // Account squatting: someone signs up with another person's email and never verifies it. When the owner later signs
  // in with GitHub (which says the email is theirs and verified), linking it would hand them the squatter's account,
  // password included: accountLinking.requireLocalEmailVerified refuses. Once the owner verifies, GitHub links.
  // GitHub itself is a local stub: a preload sends the server's fetches to github.com / api.github.com there.
  authIt(
    "GitHub sign-in doesn't link to an unverified local account with its email; it links once that email is verified",
    async () => {
      const email = `forge-squat-${randomBytes(4).toString("hex")}@example.com`;
      const github = await startGitHubStub({ id: 4242, login: "forge-owner", name: "Owner", email });
      const port = await freePort();
      const serverBase = `http://127.0.0.1:${port}`;
      const server = startNext(port, {
        BETTER_AUTH_URL: serverBase,
        ...FAKE_GITHUB,
        FORGE_GITHUB_STUB: github.url,
        NODE_OPTIONS: `--import=${pathToFileURL(github.preload).href}`,
      });
      const headers = { origin: serverBase, "x-forwarded-for": "198.18.6.1" };
      /** The whole GitHub flow as a browser runs it: start, GitHub's redirect back with a code, the callback. */
      const signInWithGitHub = async () => {
        const start = await authPost(serverBase, "sign-in/social", { provider: "github", callbackURL: "/" }, headers);
        expect(start.status, `${await start.clone().text()}\n${server.log()}`).toBe(200);
        const state = new URL(((await start.json()) as { url: string }).url).searchParams.get("state") ?? "";
        const callback = await fetch(`${serverBase}/api/auth/callback/github?code=stub-code&state=${state}`, {
          redirect: "manual",
          headers: { ...headers, cookie: sessionCookie(start) },
        });
        return {
          status: callback.status,
          location: callback.headers.get("location") ?? "",
          cookie: sessionCookie(callback),
        };
      };
      const githubAccounts = () =>
        Number(
          sqlScalar(
            `select count(*) from account a join "user" u on u.id = a.user_id where u.email = '${email}' and a.provider_id = 'github'`,
          ),
        );
      try {
        await waitForPage(`${serverBase}/`, 60_000).catch((error: Error) => {
          throw new Error(`${error.message}\nnext start output:\n${server.log()}`);
        });
        // The squatter: an email + password account nobody verified.
        const signUp = await authPost(
          serverBase,
          "sign-up/email",
          { name: "Squatter", email, password: PASSWORD },
          headers,
        );
        expect(signUp.status, await signUp.clone().text()).toBe(200);

        const refused = await signInWithGitHub();
        expect(refused.status, server.log()).toBe(302);
        expect(refused.location).toMatch(/error=/);
        expect(refused.cookie).not.toMatch(/session_token=/);
        expect(githubAccounts()).toBe(0);
        // The stub was really asked: the code exchange (with the app's credentials), then the profile and emails.
        expect(github.requests.map((request) => request.split(" ").slice(0, 2).join(" "))).toEqual([
          "POST /github.com/login/oauth/access_token",
          "GET /api.github.com/user",
          "GET /api.github.com/user/emails",
        ]);
        expect(github.requests[0]).toContain("forge-test-client");

        // The owner opens the link in their mailbox; now GitHub may link and sign them in.
        const opened = await fetch(await verificationLink(email, server.log), { redirect: "manual", headers });
        expect(opened.status, await opened.clone().text()).toBe(302);
        const linked = await signInWithGitHub();
        expect(linked.status, server.log()).toBe(302);
        expect(linked.location).not.toMatch(/error=/);
        expect(linked.cookie).toMatch(/session_token=/);
        expect(githubAccounts()).toBe(1);
      } finally {
        await stopProcessTree(server.process);
        await github.close();
      }
    },
    3 * MINUTES,
  );

  // Posting a Google ID token skips state and PKCE (its nonce is optional): only the redirect flow is allowed.
  authIt(
    "Google sign-in with a posted ID token is refused; the redirect flow still starts",
    async () => {
      const port = await freePort();
      const origin = "http://localhost:3000";
      const server = startNext(port, { BETTER_AUTH_URL: origin, ...FAKE_GOOGLE });
      const serverBase = `http://127.0.0.1:${port}`;
      // A client IP of its own: rate-limit counters are in the shared database, and earlier tests post to this path.
      const headers = { origin, "x-forwarded-for": "198.18.3.2" };
      try {
        await waitForPage(`${serverBase}/`, 60_000).catch((error: Error) => {
          throw new Error(`${error.message}\nnext start output:\n${server.log()}`);
        });
        const posted = await authPost(
          serverBase,
          "sign-in/social",
          { provider: "google", callbackURL: "/", idToken: { token: "not-a-real-id-token" } },
          headers,
        );
        // Without the option this is 401 "Invalid token": Better Auth tried to verify it.
        expect(posted.status, `${await posted.clone().text()}\n${server.log()}`).toBe(404);
        expect(await posted.text()).toContain("id_token not supported");
        const redirect = await authPost(
          serverBase,
          "sign-in/social",
          { provider: "google", callbackURL: "/" },
          headers,
        );
        expect(redirect.status, await redirect.clone().text()).toBe(200);
        const { url } = (await redirect.json()) as { url: string };
        expect(new URL(url).hostname).toBe("accounts.google.com");
      } finally {
        await stopProcessTree(server.process);
      }
    },
    3 * MINUTES,
  );

  authIt(
    "production with no usable client-IP source does not start: a spoofable x-forwarded-for is never the fallback",
    async () => {
      // The local .env names x-forwarded-for; a real deployment has nothing until someone chooses.
      expect(readFileSync(join(app, ".env"), "utf8")).toMatch(/^AUTH_IP_HEADER=x-forwarded-for$/m);
      // Empty values win over the .env file (Next only fills variables that aren't set). "*" is set but not an
      // address: Better Auth would drop it with a warning and trust a single x-forwarded-for value again.
      // The secrets: Better Auth refuses its public default only when NODE_ENV is "production" at runtime.
      // Plain HTTP outside localhost: the session cookie would lose Secure.
      for (const [overrides, reason] of [
        [{ AUTH_IP_HEADER: "", TRUSTED_PROXIES: "" }, "AUTH_IP_HEADER or"],
        [{ AUTH_IP_HEADER: "", TRUSTED_PROXIES: "*" }, "TRUSTED_PROXIES accepts"],
        [{ BETTER_AUTH_SECRET: "", NODE_ENV: "staging" }, "BETTER_AUTH_SECRET"],
        [{ BETTER_AUTH_SECRET: "better-auth-secret-12345678901234567890", NODE_ENV: "staging" }, "BETTER_AUTH_SECRET"],
        [{ BETTER_AUTH_URL: "http://app.example.com" }, "BETTER_AUTH_URL must be"],
        // The .env's x-forwarded-for on a server (public https URL) without TRUSTED_PROXIES: spoofable per request.
        [{ BETTER_AUTH_URL: "https://app.example.com" }, "AUTH_IP_HEADER=x-forwarded-for needs TRUSTED_PROXIES"],
      ] as const) {
        const port = await freePort();
        const server = startNext(port, { BETTER_AUTH_URL: `http://127.0.0.1:${port}`, ...overrides });
        try {
          const code = await exitCode(server.process, 60_000);
          // Exited, and with an error: still "running" means it started anyway.
          expect(
            typeof code === "number" && code !== 0,
            `${JSON.stringify(overrides)}: ${code}\nnext start output:\n${server.log()}`,
          ).toBe(true);
          expect(server.log()).toContain(reason);
          expect(await portIsFree(port)).toBe(true);
        } finally {
          await stopProcessTree(server.process);
        }
      }
    },
    3 * MINUTES,
  );

  authIt(
    "TEST or NODE_ENV=test at runtime leaves the origin checks on: no cross-site sign-up, no foreign callbackURL",
    async () => {
      const port = await freePort();
      const base = `http://127.0.0.1:${port}`;
      // Better Auth's own default skips origin/CSRF checks whenever TEST is set (even "0") or NODE_ENV is "test".
      const server = startNext(port, { BETTER_AUTH_URL: base, TEST: "0", NODE_ENV: "test" });
      try {
        await waitForPage(`${base}/`, 60_000).catch((error: Error) => {
          throw new Error(`${error.message}\nnext start output:\n${server.log()}`);
        });
        const email = `forge-${randomBytes(4).toString("hex")}@example.com`;
        const body = { name: "Forge Test", email, password: "long password 1" };
        const foreign = await authPost(base, "sign-up/email", body, { origin: "https://evil.example" });
        expect(foreign.status, `${await foreign.clone().text()}\n${server.log()}`).toBe(403);
        const redirect = await authPost(base, "sign-up/email", { ...body, callbackURL: "https://evil.example/steal" });
        expect(redirect.status, await redirect.clone().text()).toBe(403);
        expect(await redirect.text()).toContain("Invalid callbackURL");
      } finally {
        await stopProcessTree(server.process);
      }
    },
    3 * MINUTES,
  );

  authIt(
    "TRUSTED_PROXIES alone: each client gets its own limit from x-forwarded-for, whatever NODE_ENV says at runtime",
    async () => {
      const port = await freePort();
      const proxied = `http://127.0.0.1:${port}`;
      // NODE_ENV=staging at runtime used to turn Better Auth's rate limiting off (it read the runtime value).
      const server = startNext(port, {
        BETTER_AUTH_URL: proxied,
        AUTH_IP_HEADER: "",
        TRUSTED_PROXIES: "10.0.0.5",
        NODE_ENV: "staging",
      });
      try {
        await waitForPage(`${proxied}/`, 60_000).catch((error: Error) => {
          throw new Error(`${error.message}\nnext start output:\n${server.log()}`);
        });
        // No proxy runs here: the test sends what a proxy at 10.0.0.5 would forward ("<client>, 10.0.0.5"). A client
        // reaching this port directly could send the same header, which is why the README says the proxy must be the
        // only way to reach the app.
        const attempt = (client: string) =>
          authPost(
            proxied,
            "sign-in/email",
            { email: "nobody@example.com", password: "not the password" },
            { "x-forwarded-for": `${client}, 10.0.0.5` },
          );
        const client = `198.51.100.${1 + ((randomBytes(1)[0] ?? 0) % 250)}`;
        const statuses: number[] = [];
        for (let i = 0; i < 5; i++) statuses.push((await attempt(client)).status);
        expect(statuses, server.log()).toContain(429);
        // Another client through the same proxy is not locked out by the first one.
        expect((await attempt(`198.51.100.${(Number(client.split(".")[3]) % 250) + 2}`)).status).toBe(401);
      } finally {
        await stopProcessTree(server.process);
      }
    },
    3 * MINUTES,
  );

  // Better Auth reads x-forwarded-for by default: only a client IP from AUTH_IP_HEADER proves auth.ts wires it.
  authIt(
    "AUTH_IP_HEADER=x-real-ip: the limit follows x-real-ip, whatever x-forwarded-for says",
    async () => {
      const port = await freePort();
      const base = `http://127.0.0.1:${port}`;
      const server = startNext(port, { BETTER_AUTH_URL: base, AUTH_IP_HEADER: "x-real-ip", TRUSTED_PROXIES: "" });
      try {
        await waitForPage(`${base}/`, 60_000).catch((error: Error) => {
          throw new Error(`${error.message}\nnext start output:\n${server.log()}`);
        });
        const attempt = (realIp: string, forwarded: string) =>
          authPost(
            base,
            "sign-in/email",
            { email: "nobody@example.com", password: "not the password" },
            { "x-real-ip": realIp, "x-forwarded-for": forwarded },
          );
        const octet = 1 + ((randomBytes(1)[0] ?? 0) % 250);
        const client = `192.0.2.${octet}`;
        // A new x-forwarded-for on every attempt does not reset the limit of a fixed x-real-ip.
        const statuses: number[] = [];
        for (let i = 0; i < 5; i++) statuses.push((await attempt(client, `198.18.2.${1 + i}`)).status);
        expect(statuses, server.log()).toContain(429);
        // Another x-real-ip, with the x-forwarded-for of the locked-out attempts, is a client of its own.
        expect((await attempt(`192.0.2.${(octet % 250) + 2}`, "198.18.2.1")).status).toBe(401);
      } finally {
        await stopProcessTree(server.process);
      }
    },
    3 * MINUTES,
  );

  afterAll(async () => {
    await stopServer();
    await stopProcess(apiServer);
    apiServer = undefined;
    // Free 5432 for the compose stack below.
    if (!SKIP_DOCKER) exec("docker", ["compose", "down", "--volumes"]);
    spawnSync("docker", ["rm", "--force", "--volumes", postgresContainer], { stdio: "ignore" });
  }, 5 * MINUTES);
});

let apiBase = "";

/** Starts the built API server (apps/api) on a free port (API_PORT); it loads the root .env itself, like in development. */
async function startApi(): Promise<string> {
  const port = await freePort();
  apiBase = `http://127.0.0.1:${port}`;
  // As the Dockerfile and a deployment run it: outside production it listens on 127.0.0.1 only (tested below).
  // PORT is the web app's (the root .env serves both): another free port, which the API must not take.
  const webPort = await freePort();
  apiServer = spawn(process.execPath, [apiEntry ?? ""], {
    cwd: join(app, "apps/api"),
    env: env({ API_PORT: String(port), PORT: String(webPort === port ? port + 1 : webPort), NODE_ENV: "production" }),
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  apiServer.stdout?.on("data", (chunk: Buffer) => {
    log += chunk.toString();
  });
  apiServer.stderr?.on("data", (chunk: Buffer) => {
    log += chunk.toString();
  });
  try {
    await waitForPage(`${apiBase}/health`, 60_000);
  } catch (error) {
    throw new Error(`${(error as Error).message}\napi output:\n${log}`);
  }
  return apiBase;
}

describe.runIf(hasDocker && !SKIP_DOCKER)(`${JSON.stringify(config)}: Docker`, () => {
  it(
    "`docker compose up --build` from a cold start serves the app on :3000, with no secret in the image",
    async () => {
      // Exactly what the README says to run, with the template's own 3000:3000 mapping and a wiped database.
      expect(await portIsFree(3000), "port 3000 is taken: stop whatever uses it to run this test").toBe(true);
      if (apiEntry !== undefined)
        expect(await portIsFree(4000), "port 4000 is taken: stop whatever uses it to run this test").toBe(true);
      // compose pins API_PORT over env_file: a local API_PORT in .env can't move the container off 4000.
      const envFile = join(app, ".env");
      const localEnv = readFileSync(envFile, "utf8");
      if (apiEntry !== undefined) {
        expect(localEnv).toMatch(/^API_PORT=4000$/m);
        writeFileSync(envFile, localEnv.replace(/^API_PORT=4000$/m, "API_PORT=4999"));
        onTestFinished(() => writeFileSync(envFile, localEnv));
      }
      exec("docker", ["compose", "down", "--volumes"]);
      const up = exec("docker", ["compose", "up", "--detach", "--build"]);
      expect(up.code, up.output).toBe(0);
      expect(up.output).not.toContain("BetterAuthError");
      const base = "http://localhost:3000"; // matches BETTER_AUTH_URL in the generated .env
      try {
        await waitForPage(`${base}/`, 3 * MINUTES);
      } catch (error) {
        throw new Error(`${(error as Error).message}
compose logs:
${exec("docker", ["compose", "logs", "--no-color", "--tail", "60"]).output}`);
      }
      if (hasAuth) {
        const signUp = await authPost(base, "sign-up/email", {
          name: "Docker Test",
          email: `docker-${randomBytes(4).toString("hex")}@example.com`,
          password: "correct horse battery staple",
        });
        expect(signUp.status, await signUp.clone().text()).toBe(200);
      }
      if (apiEntry !== undefined) {
        // Container to container: the API reaches db by service name, the web app reaches the API as http://api:4000.
        expect(JSON.parse(await waitForPage("http://localhost:4000/health", 2 * MINUTES))).toEqual(expectedApiHealth);
        expect(await (await fetch(`${base}/`)).text()).toContain('data-api-status="up"');
      }
      // Logs rotate: a stream of refused requests (each one logged) can't fill the host's disk.
      for (const service of apiEntry === undefined ? ["app"] : ["app", "api"]) {
        const container = exec("docker", ["compose", "ps", "--quiet", service]).output.trim();
        const logConfig = exec("docker", ["inspect", "--format", "{{json .HostConfig.LogConfig}}", container]);
        expect(JSON.parse(logConfig.output), `${service} logging`).toEqual({
          Type: "json-file",
          Config: { "max-size": "10m", "max-file": "3" },
        });
      }
      // .env (env_file) carries the db superuser's password: the app and the API get it blanked, so code running
      // in them can't log in as the superuser.
      if (config.database === "postgres-drizzle") {
        expect(readFileSync(join(app, ".env"), "utf8")).toMatch(/^POSTGRES_PASSWORD=\S{40,}$/m);
        for (const service of apiEntry === undefined ? ["app"] : ["app", "api"]) {
          const seen = exec("docker", [
            "compose",
            "exec",
            "-T",
            service,
            "node",
            "-e",
            "process.stdout.write(JSON.stringify(process.env.POSTGRES_PASSWORD ?? null))",
          ]);
          expect(seen.output.trim(), `${service} sees POSTGRES_PASSWORD`).toBe('""');
        }
      }
      // No .env (secrets) and no local database (accounts, sessions) anywhere under /app, in the web or API image.
      for (const service of apiEntry === undefined ? ["app"] : ["app", "api"]) {
        const image = exec("docker", ["compose", "images", service, "--quiet"]).output.trim().split("\n")[0] ?? "";
        expect(image, `no image for ${service}`).not.toBe("");
        const found = exec("docker", [
          "run",
          "--rm",
          "--entrypoint",
          "sh",
          image,
          "-c",
          "find /app -name '.env' -o -name 'local.db*' -o -name '.env.local' | grep -v node_modules || true",
        ]);
        expect(found.output.trim(), `${service} image`).toBe("");
      }
    },
    15 * MINUTES,
  );
});

// Last on purpose: it replaces the production build in .next, which every test above serves.
describe.skipIf(!hasAuth || (SKIP_DOCKER && needsDockerForDb))(`${JSON.stringify(config)}: development build`, () => {
  it(
    "a development build (next build --debug-prerender) refuses `next start`, unless debugged on localhost",
    async () => {
      // The opt-in is a command-line value: the CLI never writes it into .env, which compose and standalone carry.
      expect(readFileSync(join(app, ".env"), "utf8")).not.toContain("ALLOW_DEVELOPMENT_BUILD");
      if (config.layout === "turborepo") {
        // Built by the running app block above: without it the failure below would be an unrelated @repo/db error.
        expect(existsSync(join(app, "packages/db/dist")), "packages/db was not built by the running app block").toBe(
          true,
        );
      }
      // --debug-prerender inlines NODE_ENV=development: served by `next start`, every production check above is off.
      const build = spawnSync(process.execPath, [nextBin(), "build", "--debug-prerender"], {
        cwd: join(app, webDir),
        encoding: "utf8",
        env: env(),
        timeout: 10 * MINUTES,
      });
      expect(build.status, `${build.stdout}\n${build.stderr}`).toBe(0);

      // The guard reads __NEXT_DEV_SERVER and NEXT_RUNTIME as values Next inlines at build time. `next start` below
      // also sets NEXT_RUNTIME at runtime and standalone server.js doesn't, so only the built code shows whether a
      // Next upgrade stopped inlining them (the guard would then let this build run in Docker).
      const serverDir = join(app, webDir, ".next", "server");
      const guardChunks = readdirSync(serverDir, { recursive: true, encoding: "utf8" })
        .filter((file) => file.endsWith(".js"))
        .map((file) => readFileSync(join(serverDir, file), "utf8"))
        .filter((code) => code.includes("This is a development build"));
      expect(guardChunks.length, "no server chunk contains the development-build guard").toBeGreaterThan(0);
      for (const code of guardChunks) {
        expect(code).not.toMatch(/process\.env\.NEXT_RUNTIME|process\.env\.__NEXT_DEV_SERVER/);
      }

      // No opt-in; a typo ("true" is not a decision); the opt-in on a server (its BETTER_AUTH_URL isn't localhost),
      // as when a .env with ALLOW_DEVELOPMENT_BUILD=1 travels with compose or .next/standalone.
      for (const overrides of [
        {},
        { ALLOW_DEVELOPMENT_BUILD: "true" },
        { ALLOW_DEVELOPMENT_BUILD: "1", BETTER_AUTH_URL: "https://app.example.com" },
        { ALLOW_DEVELOPMENT_BUILD: "1", BETTER_AUTH_URL: "http://app.example.com" },
      ] as Record<string, string>[]) {
        const port = await freePort();
        const server = startNext(port, { BETTER_AUTH_URL: `http://127.0.0.1:${port}`, ...overrides });
        try {
          const code = await exitCode(server.process, 60_000);
          expect(
            typeof code === "number" && code !== 0,
            `${JSON.stringify(overrides)}: ${code}\nnext start output:\n${server.log()}`,
          ).toBe(true);
          expect(server.log()).toContain("This is a development build");
          expect(await portIsFree(port)).toBe(true);
        } finally {
          await stopProcessTree(server.process);
        }
      }

      // Debugging a prerender error locally still works: the sign-in page needs no database.
      const allowed = await freePort();
      const debug = startNext(allowed, {
        BETTER_AUTH_URL: `http://127.0.0.1:${allowed}`,
        ALLOW_DEVELOPMENT_BUILD: "1",
      });
      try {
        await waitForPage(`http://127.0.0.1:${allowed}/sign-in`, 60_000).catch((error: Error) => {
          throw new Error(`${error.message}\nnext start output:\n${debug.log()}`);
        });
        expect(debug.log()).toContain("development build");
      } finally {
        await stopProcessTree(debug.process);
      }
    },
    15 * MINUTES,
  );
});

/** next's CLI: in the app's node_modules, or hoisted to the root by npm/bun workspaces. */
function nextBin(): string {
  const candidates = [
    join(app, webDir, "node_modules/next/dist/bin/next"),
    join(app, "node_modules/next/dist/bin/next"),
  ];
  const found = candidates.find((candidate) => existsSync(candidate));
  if (!found) throw new Error(`next is not installed in ${candidates.join(" or ")}`);
  return found;
}

/** Postgres from the project's own compose file when it has one, otherwise a plain container matching .env. */
/** GET over node:http (fetch can't set Host), to localhost: the status code. */
/** The web app's `dev` script after `next`: ["dev", "-H", "localhost"]. */
function devScriptArgs(): string[] {
  const scripts = JSON.parse(readFileSync(join(app, webDir, "package.json"), "utf8")).scripts as Record<string, string>;
  return (scripts.dev ?? "").split(" ").slice(1);
}

/** Runs next dev with `args` on `port` and waits (3 minutes at most) for it to exit: its exit code and output. */
async function devUntilExit(args: string[], port: number): Promise<{ code: number | null | string; log: string }> {
  const dev = spawnNext([...args, "--port", String(port)], {
    cwd: join(app, webDir),
    env: env(),
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  const append = (chunk: Buffer) => {
    log += chunk.toString();
  };
  dev.stdout?.on("data", append);
  dev.stderr?.on("data", append);
  try {
    const exited = new Promise<number | null>((resolve) => dev.once("exit", resolve));
    // Instrumentation runs while the server prepares; a request makes sure it does.
    void fetch(`http://localhost:${port}/`).catch(() => undefined);
    const code = await Promise.race([
      exited,
      new Promise<string>((resolve) => setTimeout(() => resolve("still running after 3 minutes"), 3 * MINUTES)),
    ]);
    return { code, log };
  } finally {
    await stopProcessTree(dev);
  }
}

let ipv6Loopback: Promise<boolean> | undefined;
/** Whether this machine has ::1 (the loopback guard needs both families to be tested). */
function hasIPv6Loopback(): Promise<boolean> {
  ipv6Loopback ??= new Promise((resolve) => {
    const probe = createServer().listen({ host: "::1", port: 0 }, () => probe.close(() => resolve(true)));
    probe.on("error", () => resolve(false));
  });
  return ipv6Loopback;
}

function rawGet(port: number, path: string, headers: Record<string, string>): Promise<number> {
  return new Promise((resolve, reject) => {
    const request = httpRequest({ host: "localhost", port, path, headers }, (response) => {
      response.resume();
      resolve(response.statusCode ?? 0);
    });
    request.on("error", reject);
    request.end();
  });
}

async function startDatabase(): Promise<void> {
  if (config.database !== "postgres-drizzle") return;
  // Another project's Postgres on 5432 would fail the bind deep inside compose: say which one, up front.
  const holders = exec("docker", ["ps", "--filter", "publish=5432", "--format", "{{.Names}}"]).output.trim();
  if (holders)
    throw new Error(`Port 5432 is taken by container(s): ${holders}. Stop them (docker stop ${holders}) and re-run.`);
  if (hasDocker) {
    const up = exec("docker", ["compose", "up", "--detach", "--wait", "db"]);
    if (up.code !== 0) throw new Error(`docker compose up db failed:\n${up.output}`);
    return;
  }
  const started = exec("docker", [
    "run",
    "--detach",
    "--name",
    postgresContainer,
    "--publish",
    "127.0.0.1:5432:5432",
    "--env",
    "POSTGRES_USER=postgres",
    "--env",
    "POSTGRES_PASSWORD=postgres",
    "--env",
    "POSTGRES_DB=app",
    "postgres:17-alpine",
  ]);
  if (started.code !== 0) throw new Error(`docker run postgres failed:\n${started.output}`);
  const deadline = Date.now() + 60_000;
  // Over TCP: on first start the image runs a socket-only init server, then restarts it. A socket check passes during
  // init, and db:migrate then hits the restart ("db:migrate failed" with no message, weekly 20/12).
  const ready = ["exec", postgresContainer, "pg_isready", "-h", "127.0.0.1", "-U", "postgres", "-d", "app"];
  while (exec("docker", ready).code !== 0) {
    if (Date.now() > deadline) throw new Error("Postgres did not become ready");
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  // What compose's init script does: the CLI's .env connects as `app`, not as the superuser.
  const role = exec("docker", [
    "exec",
    postgresContainer,
    "psql",
    "-U",
    "postgres",
    "-d",
    "app",
    "-c",
    POSTGRES_APP_ROLE_SQL,
  ]);
  if (role.code !== 0) throw new Error(`creating the app role failed:\n${role.output}`);
}

function authPost(base: string, path: string, body: Record<string, unknown>, headers: Record<string, string> = {}) {
  return fetch(`${base}/api/auth/${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: base, ...headers },
    body: JSON.stringify(body),
  });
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
  await stopProcess(running);
}

// On Linux and macOS each `next` runs in its own process group (detached), so stopping it reaches the server child
// `next dev` starts too: signalling the CLI alone left that child writing to .next/dev while afterAll deleted the
// project (ENOTEMPTY, weekly 20/12). Windows uses taskkill /T instead (stopProcessTree).
const PROCESS_GROUPS = process.platform !== "win32";
const groupLeaders = new WeakSet<ChildProcess>();

/** next's CLI with these arguments, as its own process group where the OS has them. */
function spawnNext(args: string[], options: SpawnOptions): ChildProcess {
  const child = spawn(process.execPath, [nextBin(), ...args], { ...options, detached: PROCESS_GROUPS });
  if (PROCESS_GROUPS) groupLeaders.add(child);
  return child;
}

/** Whether any process of the group led by `pid` is still alive. */
function groupAlive(pid: number): boolean {
  try {
    process.kill(-pid, 0);
    return true;
  } catch {
    return false; // ESRCH: the whole group is gone
  }
}

/** Stops the group led by `pid`: SIGTERM, then SIGKILL for whatever is still there after 10 seconds. */
async function stopGroup(pid: number): Promise<void> {
  const signal = (name: NodeJS.Signals) => {
    if (groupAlive(pid)) process.kill(-pid, name);
  };
  signal("SIGTERM");
  const deadline = Date.now() + 10_000;
  while (groupAlive(pid) && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 100));
  signal("SIGKILL");
  while (groupAlive(pid)) await new Promise((resolve) => setTimeout(resolve, 50));
}

async function stopProcess(running: ChildProcess | undefined): Promise<void> {
  if (!running) return;
  // A process group outlives its leader: stop it even when `next` itself has already exited.
  if (groupLeaders.has(running) && running.pid !== undefined) return stopGroup(running.pid);
  // A process killed by a signal keeps exitCode null and sets signalCode: check both, or this waits forever.
  if (running.exitCode !== null || running.signalCode !== null) return;
  // Windows keeps the folder locked until the server process has fully exited.
  const exited = new Promise((resolve) => running.once("exit", resolve));
  running.kill();
  await exited;
}

/** `next dev` runs the server in a child process: on Windows kill() would orphan it (port and folder stay locked). */
async function stopProcessTree(running: ChildProcess): Promise<void> {
  if (process.platform === "win32" && running.pid !== undefined && running.exitCode === null) {
    spawnSync("taskkill", ["/pid", String(running.pid), "/T", "/F"], { stdio: "ignore" });
  }
  await stopProcess(running);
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

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      probe.close(() =>
        typeof address === "object" && address ? resolve(address.port) : reject(new Error("no port")),
      );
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

/** A second `next start` of the built web app on `port`, with env overrides; its output is collected for messages. */
/**
 * A stand-in for GitHub's OAuth and API endpoints, for one user whose single email GitHub says is verified, plus the
 * preload that sends the app's fetches to github.com and api.github.com here (`/<host><path>`). Better Auth hardcodes
 * those hosts. Each request is recorded as "METHOD /host/path body".
 */
async function startGitHubStub(user: { id: number; login: string; name: string; email: string }) {
  const requests: string[] = [];
  const server = createHttpServer((request, response) => {
    let body = "";
    request.on("data", (chunk: Buffer) => {
      body += chunk.toString();
    });
    request.on("end", () => {
      requests.push(`${request.method} ${request.url} ${body}`);
      const path = new URL(request.url ?? "/", "http://stub").pathname;
      const answer =
        path === "/github.com/login/oauth/access_token"
          ? { access_token: "stub-access-token", token_type: "bearer", scope: "read:user,user:email" }
          : path === "/api.github.com/user"
            ? { ...user, avatar_url: "https://avatars.example.com/u/4242" }
            : path === "/api.github.com/user/emails"
              ? [{ email: user.email, primary: true, verified: true, visibility: "public" }]
              : undefined;
      response.writeHead(answer ? 200 : 404, { "content-type": "application/json" });
      response.end(JSON.stringify(answer ?? { message: "Not Found" }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const url = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;
  const preload = join(root, "github-stub-preload.mjs");
  writeFileSync(
    preload,
    `const stub = process.env.FORGE_GITHUB_STUB;
const original = globalThis.fetch;
globalThis.fetch = (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (!stub || (url.hostname !== "github.com" && url.hostname !== "api.github.com")) return original(input, init);
  const target = new URL(\`/\${url.hostname}\${url.pathname}\${url.search}\`, stub);
  return input instanceof Request ? original(new Request(target, input), init) : original(target, init);
};
`,
  );
  return {
    url,
    preload,
    requests,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

function startNext(port: number, overrides: Record<string, string>): { process: ChildProcess; log: () => string } {
  const child = spawnNext(["start", "--port", String(port)], {
    cwd: join(app, webDir),
    env: env(overrides),
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  const append = (chunk: Buffer) => {
    log += chunk.toString();
  };
  child.stdout?.on("data", append);
  child.stderr?.on("data", append);
  return { process: child, log: () => log };
}

/** The process's exit code, or "running" if it is still up after `timeoutMs`. */
function exitCode(child: ChildProcess, timeoutMs: number): Promise<number | null | "running"> {
  if (child.exitCode !== null) return Promise.resolve(child.exitCode);
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve("running"), timeoutMs);
    child.once("exit", (code) => {
      clearTimeout(timer);
      resolve(code);
    });
  });
}

/** One value from the running stack's database: psql in the Postgres container, or libSQL from the project itself. */
function sqlScalar(query: string): string {
  if (config.database === "postgres-drizzle") {
    const psql = ["psql", "-U", "postgres", "-d", "app", "-tAc", query];
    const result = hasDocker
      ? exec("docker", ["compose", "exec", "-T", "db", ...psql])
      : exec("docker", ["exec", postgresContainer, ...psql]);
    if (result.code !== 0) throw new Error(`psql failed:\n${result.output}`);
    return result.output.trim();
  }
  // @libsql/client is installed where the database code lives: packages/db in a Turborepo, the app otherwise.
  const cwd = config.layout === "turborepo" ? join(app, "packages/db") : app;
  const script = `const { createClient } = await import("@libsql/client");
const client = createClient({ url: ${JSON.stringify(pathToFileURL(join(app, "local.db")).href)} });
const { rows } = await client.execute(${JSON.stringify(query)});
console.log(Object.values(rows[0] ?? {})[0]);`;
  const result = spawnSync(process.execPath, ["--input-type=module", "-e", script], {
    cwd,
    encoding: "utf8",
    env: env(),
  });
  if (result.status !== 0) throw new Error(`libSQL query failed:\n${result.stderr}`);
  return result.stdout.trim();
}
