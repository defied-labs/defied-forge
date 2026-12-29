import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { networkInterfaces } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { waitForPage } from "./http.js";
import { freePort, stopProcessTree } from "./processes.js";
import { apiBase, base } from "./servers.js";
import { apiEntry, app, config, env, exec, expectedApiHealth, hasAuth, hasDocker } from "./stack.js";

/** The production build as served: database login, headers, pages, the API. */
export function runningAppTests(): void {
  // These used to be postgres/postgres and app/app in every project: anyone who reached the port could log in.
  for (const [role, key] of [
    ["postgres", "POSTGRES_PASSWORD"],
    ["app", "POSTGRES_APP_PASSWORD"],
  ] as const)
    it.runIf(hasDocker && config.database === "postgres-drizzle")(
      `compose's Postgres role ${role} takes the random password the CLI wrote to .env, not its own name`,
      () => {
        const password = new RegExp(`^${key}=(\\S+)$`, "m").exec(readFileSync(join(app, ".env"), "utf8"))?.[1] ?? "";
        expect(password.length).toBeGreaterThanOrEqual(40);
        // From another container, as the published port is reached: inside the db container the image trusts its own
        // socket and loopback without a password.
        const psql = ["psql", "-h", "db", "-U", role, "-d", "app", "-tAc", "select 1"];
        const login = (candidate: string) =>
          exec("docker", ["compose", "run", "--rm", "--no-deps", "-T", "-e", `PGPASSWORD=${candidate}`, "db", ...psql]);
        const refused = login(role);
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
}
