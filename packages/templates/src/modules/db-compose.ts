import type { ProjectConfig } from "@defied-forge/stack-config";

/**
 * How a compose service (the web app, the API server) reaches the project's database inside the stack.
 * Database modules and the API's compose service both read this, so the URLs can't drift apart.
 * `environment` goes under the service's environment map; `rest` holds other keys (depends_on, volumes).
 */
export type ComposeDatabase = Readonly<{ environment: string; rest: string }>;

const MIGRATE_DONE = `  migrate:
    condition: service_completed_successfully`;

export function composeDatabase(config: ProjectConfig): ComposeDatabase | undefined {
  if (config.database === "postgres-drizzle") {
    return {
      environment: "DATABASE_URL: postgres://postgres:postgres@db:5432/app",
      rest: `depends_on:
  db:
    condition: service_healthy
${MIGRATE_DONE}`,
    };
  }
  if (config.database === "sqlite-drizzle") {
    return {
      environment: "DATABASE_URL: file:/app/data/app.db",
      rest: `volumes:
  - sqlite:/app/data
depends_on:
${MIGRATE_DONE}`,
    };
  }
  return undefined;
}
