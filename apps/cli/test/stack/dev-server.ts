import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { networkInterfaces } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { authPost, waitForPage } from "./http.js";
import { freePort, spawnNext, stopProcessTree } from "./processes.js";
import { app, authIt, config, env, FAKE_GITHUB, MINUTES, webDir } from "./stack.js";

/** `next dev` as the generated `dev` script runs it: origins, agent rules, loopback only. */
export function devServerTests(): void {
  authIt(
    "development: `dev --port` on a port other than BETTER_AUTH_URL's signs up; any other origin is still refused",
    async () => {
      // The user's case: .env says http://localhost:3000 and the app runs elsewhere (3000 taken, `dev --port 3101`).
      expect(readFileSync(join(app, ".env"), "utf8")).toMatch(/^BETTER_AUTH_URL=http:\/\/localhost:3000$/m);
      const port = await freePort();
      expect(port).not.toBe(3000);
      // localhost, not 127.0.0.1: `-H localhost` listens on one loopback address, ::1 on many machines.
      const devBase = `http://localhost:${port}`;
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
        // The rules are written at startup, before the first request is served. localhost, not 127.0.0.1: dev
        // listens on one loopback address, ::1 on many machines.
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
      } finally {
        await stopProcessTree(dev);
      }
    },
    6 * MINUTES,
  );

  // On a public URL, next dev is a server without rate limiting or the production checks: it stops at startup.
  authIt(
    "the `dev` script stops when BETTER_AUTH_URL isn't on localhost",
    async () => {
      const port = await freePort();
      const dev = spawnNext([...devScriptArgs(), "--port", String(port)], {
        cwd: join(app, webDir),
        env: env({ BETTER_AUTH_URL: "https://app.example.com" }),
        stdio: ["ignore", "pipe", "pipe"],
      });
      let log = "";
      const append = (chunk: Buffer) => {
        log += chunk.toString();
      };
      dev.stdout?.on("data", append);
      dev.stderr?.on("data", append);
      try {
        const code = await Promise.race([
          new Promise<number | null>((resolve) => dev.once("exit", resolve)),
          new Promise<string>((resolve) => setTimeout(() => resolve("still running after 2 minutes"), 2 * MINUTES)),
        ]);
        expect(code, log).toBe(1);
        expect(log).toContain("next dev serves https://app.example.com");
      } finally {
        await stopProcessTree(dev);
      }
    },
    3 * MINUTES,
  );
}

/** The web app's `dev` script after `next`: ["dev", "-H", "localhost"]. */
function devScriptArgs(): string[] {
  const scripts = JSON.parse(readFileSync(join(app, webDir, "package.json"), "utf8")).scripts as Record<string, string>;
  return (scripts.dev ?? "").split(" ").slice(1);
}
