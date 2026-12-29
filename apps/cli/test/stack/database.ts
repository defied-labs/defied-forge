import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { postgresAppRoleSql } from "@defied-forge/templates";
import { app, config, env, exec, hasDocker, postgresContainer } from "./stack.js";

/** Postgres from the project's own compose file when it has one, otherwise a plain container matching .env. */
export async function startDatabase(): Promise<void> {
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
  // What compose's init script does. Without compose the CLI's .env connects as `app` with the password `app`.
  const role = exec("docker", [
    "exec",
    postgresContainer,
    "psql",
    "-U",
    "postgres",
    "-d",
    "app",
    "-c",
    postgresAppRoleSql("app"),
  ]);
  if (role.code !== 0) throw new Error(`creating the app role failed:\n${role.output}`);
}

/** One value from the running stack's database: psql in the Postgres container, or libSQL from the project itself. */
export function sqlScalar(query: string): string {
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
