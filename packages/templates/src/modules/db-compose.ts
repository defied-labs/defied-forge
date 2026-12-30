import type { ProjectConfig } from "@defied-forge/stack-config";

/**
 * How a compose service (the web app, the API server) reaches the project's database inside the stack.
 * Database modules and the API's compose service both read this, so the URLs can't drift apart.
 * `environment` goes under the service's environment map; `rest` holds other keys (depends_on, volumes).
 */
type ComposeDatabase = Readonly<{ environment: string; rest: string }>;

/** Postgres as compose's other services reach it: the password is the one the db service's init script gives the role. */
// biome-ignore lint/suspicious/noTemplateCurlyInString: compose's interpolation, not a JS template.
export const COMPOSE_DATABASE_URL = "postgres://app:${POSTGRES_APP_PASSWORD}@db:5432/app";

const MIGRATE_DONE = `  migrate:
    condition: service_completed_successfully`;

export function composeDatabase(config: ProjectConfig): ComposeDatabase | undefined {
  if (config.database === "postgres-drizzle") {
    return {
      // env_file loads .env, which holds the superuser's password for the db service: blank it here, so code running
      // in the app or the API can't log in as the superuser.
      environment: `DATABASE_URL: ${COMPOSE_DATABASE_URL}\nPOSTGRES_PASSWORD: ""`,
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
