import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { waitForPage } from "./http.js";
import { exitCode, freePort, nextBin, portIsFree, startNext, stopProcessTree } from "./processes.js";
import { app, config, env, MINUTES, webDir } from "./stack.js";

/** A development build never serves as a production one. */
export function developmentBuildTests(): void {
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
}
