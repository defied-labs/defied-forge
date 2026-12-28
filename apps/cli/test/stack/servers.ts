import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { join } from "node:path";
import { expect } from "vitest";
import { startDatabase } from "./database.js";
import { authPost, sessionCookie, waitForPage } from "./http.js";
import { freePort, spawnNext, stopProcess } from "./processes.js";
import {
  apiEntry,
  app,
  config,
  env,
  exec,
  FAKE_GITHUB,
  PASSWORD,
  postgresContainer,
  runScript,
  SKIP_DOCKER,
  webDir,
} from "./stack.js";

/** The production web app (and API server) the running-app groups share. Set by startServers(). */
export let base = "";
// next start's output: verification emails land here (no RESEND_API_KEY: the console sender).
export let serverLog = "";
let server: ChildProcess | undefined;
export let apiBase = "";
let apiServer: ChildProcess | undefined;

/** How many emails to `email` the console sender printed. */
export const emailsTo = (email: string): number => serverLog.split(`Email to ${email} `).length - 1;

/** The first (or nth, from 0) link containing `path` printed in an email to `email`, waiting for after() to send it. */
async function emailedLink(email: string, path: string, log: () => string, nth = 0): Promise<string> {
  for (let attempt = 0; attempt < 40; attempt++) {
    // An email's own link comes first after its header; later ones may belong to other people's emails.
    const links = log()
      .split(`Email to ${email} `)
      .slice(1)
      .map((block) => /https?:\/\/\S+/.exec(block)?.[0] ?? "");
    const link = links.filter((url) => url.includes(path))[nth];
    if (link) return link;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`no ${path} email for ${email} in the server log:\n${log().slice(-3000)}`);
}

export const verificationLink = (email: string, log: () => string = () => serverLog, nth = 0): Promise<string> =>
  emailedLink(email, "/sign-in?verify=", log, nth);
export const resetLink = (email: string, nth = 0): Promise<string> =>
  emailedLink(email, "/api/auth/reset-password/", () => serverLog, nth);

/** The header the sign-in page sends when it was opened from the emailed `link` (src/lib/verification-link.ts). */
export const fromLink = (link: string) => ({ "x-verification-token": new URL(link).searchParams.get("verify") ?? "" });

/** Signs up, then signs in from the emailed link, which verifies the email. Returns the session cookie. */
export async function signUpVerified(email: string, headers: Record<string, string>, name = "Forge Test") {
  const signUp = await authPost(base, "sign-up/email", { name, email, password: PASSWORD }, headers);
  expect(signUp.status, await signUp.clone().text()).toBe(200);
  const token = fromLink(await verificationLink(email));
  const signIn = await authPost(base, "sign-in/email", { email, password: PASSWORD }, { ...headers, ...token });
  expect(signIn.status, await signIn.clone().text()).toBe(200);
  return sessionCookie(signIn);
}

/** Database, migrations, production build, then the API server and the web app. */
export async function startServers(): Promise<void> {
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
}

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

async function stopServer(): Promise<void> {
  const running = server;
  server = undefined;
  await stopProcess(running);
}

/** Stops both servers; does nothing when they aren't running. */
export async function stopServers(): Promise<void> {
  await stopServer();
  await stopProcess(apiServer);
  apiServer = undefined;
}

/** After the running-app groups: the servers and their database. */
export async function stopRunningApp(): Promise<void> {
  await stopServers();
  // Free 5432 for the compose stack below.
  if (!SKIP_DOCKER) exec("docker", ["compose", "down", "--volumes"]);
  spawnSync("docker", ["rm", "--force", "--volumes", postgresContainer], { stdio: "ignore" });
}
