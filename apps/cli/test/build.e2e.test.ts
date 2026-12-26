import { afterAll, beforeAll, beforeEach, describe, expect, it, type RunnerTask } from "vitest";
import { authAccountTests } from "./stack/auth-accounts.js";
import { authBrowserTests } from "./stack/auth-browser.js";
import { authLimitTests } from "./stack/auth-limits.js";
import { authPasswordResetTests } from "./stack/auth-password-reset.js";
import { authProductionTests } from "./stack/auth-production.js";
import { devServerTests } from "./stack/dev-server.js";
import { developmentBuildTests } from "./stack/development-build.js";
import { dockerTests } from "./stack/docker.js";
import { repositoryTests } from "./stack/repository.js";
import { runningAppTests } from "./stack/running-app.js";
import { startServers, stopRunningApp, stopServers } from "./stack/servers.js";
import {
  ARGS,
  AUTH_TESTS,
  config,
  createProject,
  hasAuth,
  hasDocker,
  MINUTES,
  needsDockerForDb,
  removeProject,
  run,
  SKIP_DOCKER,
} from "./stack/stack.js";

/**
 * Generate & build, for one stack: `forge create app --yes --install $FORGE_BUILD_ARGS`, then
 * every exit criterion that applies to it, for real: lint, types, tests, the CI workflow's own
 * commands in a fresh clone without secrets, the database + sign-up/sign-in, and the Docker
 * image via `docker compose up --build`. The matrix workflows run this once per stack.
 *   pnpm --filter @defied/forge-cli test:build                       # the default stack
 *   FORGE_BUILD_ARGS="--pm bun --lint none" pnpm ... test:build      # any other stack
 * Needs the network and Docker. FORGE_SKIP_DOCKER=1 skips only the parts that need Docker.
 * The auth pages run in the installed Chrome or Edge; FORGE_SKIP_BROWSER=1 skips only those tests.
 *
 * One file on purpose: every group checks the same project, built once. The groups are functions in stack/, called here
 * in the order they must run; test/stack-groups.test.ts fails when one isn't.
 */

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

beforeAll(createProject, 12 * MINUTES);

afterAll(async () => {
  await stopServers();
  removeProject();
}, 5 * MINUTES);

describe(`${JSON.stringify(config)}: repository`, repositoryTests);

describe.skipIf(SKIP_DOCKER && needsDockerForDb)(`${JSON.stringify(config)}: running app`, () => {
  beforeAll(startServers, 10 * MINUTES);

  runningAppTests();
  authAccountTests();
  authPasswordResetTests();
  authBrowserTests();
  authLimitTests();
  devServerTests();
  authProductionTests();

  afterAll(stopRunningApp, 5 * MINUTES);
});

describe.runIf(hasDocker && !SKIP_DOCKER)(`${JSON.stringify(config)}: Docker`, dockerTests);

// Last on purpose: it replaces the production build in .next, which every test above serves.
describe.skipIf(!hasAuth || (SKIP_DOCKER && needsDockerForDb))(
  `${JSON.stringify(config)}: development build`,
  developmentBuildTests,
);
