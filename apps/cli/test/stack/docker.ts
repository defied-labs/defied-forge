import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it, onTestFinished } from "vitest";
import { authPost, waitForPage } from "./http.js";
import { portIsFree } from "./processes.js";
import { apiEntry, app, config, exec, expectedApiHealth, hasAuth, MINUTES } from "./stack.js";

/** The Docker image and compose file, as the README says to run them. */
export function dockerTests(): void {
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
}
