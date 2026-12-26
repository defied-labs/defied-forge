import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { lookup } from "node:dns/promises";
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:net";
import { networkInterfaces } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { authPost, rawGet, waitForPage } from "./http.js";
import { freePort, spawnNext, stopProcessTree } from "./processes.js";
import { app, authIt, config, env, FAKE_GITHUB, hasAuth, MINUTES, webDir } from "./stack.js";

/** `next dev` as the generated `dev` script runs it: origins, agent rules, loopback only. */
export function devServerTests(): void {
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
}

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
