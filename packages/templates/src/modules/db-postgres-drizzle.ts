import type { Module, NextStep } from "@defied-forge/generator";
import type { ProjectConfig } from "@defied-forge/stack-config";
import { TEMPLATE_FILES } from "../generated/files";
import { PACKAGE_MANAGERS } from "../package-managers";
import { readmePostgres } from "../readme";
import { addonDocker } from "./addons";
import { authBetterAuth } from "./auth-better-auth";
import { COMPOSE_DATABASE_URL, composeDatabase } from "./db-compose";
import { databaseFiles, databasePackageJson, usesDbPackage } from "./db-package";

/**
 * drizzle-kit scripts, wherever drizzle.config.ts lives (the app, or packages/db). No `studio`: it serves any website
 * the browser has open (CORS *, Private Network Access) and runs the SQL it is sent (README, Database).
 */
export const DB_SCRIPTS = {
  "db:push": "drizzle-kit push",
  "db:generate": "drizzle-kit generate",
  "db:migrate": "drizzle-kit migrate",
};

/** Your own local Postgres, without compose: a role `app` that owns a database `app`. Edit it to match yours. */
const LOCAL_URL = "postgres://app:app@localhost:5432/app";

/** compose's database (below), as the `app` role: it owns the database, nothing more. */
const COMPOSE_LOCAL_URL = "postgres://app:<POSTGRES_APP_PASSWORD>@localhost:5432/app";

/** Where a password for compose's Postgres goes and how to make one: `cp .env.example .env` leaves both empty. */
const localPassword = (whose: string) =>
  `Password of ${whose}: only for this machine's Docker (compose's db service), never for a deployment. Only letters, digits, - and _, e.g. from \`openssl rand -hex 24\`. Taken when the database volume is first created: after changing it, recreate the volume (compose down -v).`;

/** compose's two passwords: the CLI writes random ones into the local .env. The app never uses the superuser's. */
const COMPOSE_PASSWORDS = [
  {
    key: "POSTGRES_PASSWORD",
    example: "",
    local: "secret",
    description: localPassword("the local Postgres superuser (administration only)"),
  },
  {
    key: "POSTGRES_APP_PASSWORD",
    example: "",
    local: "secret",
    description: localPassword("the role the app connects as, the same as in DATABASE_URL"),
  },
] as const;

/** The role the app and its migrations use, created on the volume's first start (docker-entrypoint-initdb.d). */
export const postgresAppRoleSql = (password: string) =>
  `CREATE ROLE app LOGIN PASSWORD '${password}' NOSUPERUSER NOCREATEDB NOCREATEROLE;
ALTER DATABASE app OWNER TO app;`;

// biome-ignore lint/suspicious/noTemplateCurlyInString: compose's interpolation, not a JS template.
const APP_PASSWORD_FROM_ENV = "${POSTGRES_APP_PASSWORD:?set POSTGRES_APP_PASSWORD in .env}";

/** Top-level compose keys: the data volume and the init script as an inline config (Compose 2.23+). */
const COMPOSE_TOP_LEVEL = `volumes:
  pgdata:
configs:
  postgres-app-role:
    content: |
${postgresAppRoleSql(APP_PASSWORD_FROM_ENV)
  .split("\n")
  .map((line) => `      ${line}`)
  .join("\n")}`;

const composeService = (migrateCommand: string, workingDir: string) => `db:
  image: postgres:17-alpine
  environment:
    POSTGRES_USER: postgres
    # The superuser's: random per project, from the root .env (applied when the volume is first created).
    POSTGRES_PASSWORD: \${POSTGRES_PASSWORD:?set POSTGRES_PASSWORD in .env}
    POSTGRES_DB: app
  ports:
    # Local machine only: the app container reaches it as db:5432 without this.
    - "127.0.0.1:5432:5432"
  volumes:
    - pgdata:/var/lib/postgresql/data
  # Creates the app role on first start. An existing volume keeps its roles: \`docker compose down -v\` resets it.
  configs:
    - source: postgres-app-role
      target: /docker-entrypoint-initdb.d/app-role.sql
  healthcheck:
    # TCP, not the socket: on first start the image runs a socket-only init server, then restarts it.
    test: ["CMD-SHELL", "pg_isready -h 127.0.0.1 -U postgres -d app"]
    interval: 2s
    timeout: 5s
    retries: 15
    # First start initialises the data folder: slow hosts (WSL2) get this long before failures count.
    start_period: 30s
# One-shot: applies the migrations before the app starts.
migrate:
  build:
    context: .
    target: build
${workingDir}  command: ${migrateCommand}
  environment:
    DATABASE_URL: ${COMPOSE_DATABASE_URL}
  depends_on:
    db:
      condition: service_healthy`;

/** In the monorepo the migrations run inside packages/db, where drizzle.config.ts lives. */
export const migrateWorkingDir = (config: ProjectConfig) =>
  usesDbPackage(config) ? "  working_dir: /app/packages/db\n" : "";

/** Slot fills that depend on which other modules are selected (filling an undeclared slot is an error). */
function slots(config: ProjectConfig): Record<string, string> {
  const fills: Record<string, string> = {
    "home-included": usesDbPackage(config)
      ? '"Drizzle ORM on PostgreSQL (packages/db)",'
      : '"Drizzle ORM on PostgreSQL (src/db)",',
    "readme-sections": readmePostgres(config),
  };
  // schema.ts must export something: Better Auth's tables, or an empty module until you add yours.
  if (!authBetterAuth.when(config)) fills["schema-exports"] = "export {};";
  const compose = composeDatabase(config);
  if (addonDocker.when(config) && compose) {
    fills["compose-services"] = composeService(
      PACKAGE_MANAGERS[config.packageManager].composeRun("db:migrate"),
      migrateWorkingDir(config),
    );
    fills["compose-app-env"] = compose.environment;
    fills["compose-app"] = compose.rest;
    fills["compose-volumes"] = COMPOSE_TOP_LEVEL;
  }
  return fills;
}

function nextSteps(config: ProjectConfig): NextStep[] {
  const database: NextStep = addonDocker.when(config)
    ? { command: "docker compose up -d --wait db", note: "start Postgres, wait until ready" }
    : { text: "Point DATABASE_URL in .env at your Postgres" };
  return [database, { script: "db:migrate", note: "create the tables" }];
}

/** Drizzle ORM on PostgreSQL through node-postgres, with drizzle-kit for schema changes. */
export const dbPostgresDrizzle: Module = {
  id: "db/postgres-drizzle",
  when: (config) => config.database === "postgres-drizzle",
  implements: () => ["database:postgres-drizzle"],
  files: (config) => databaseFiles(config, TEMPLATE_FILES["db-postgres-drizzle"], "pg"),
  packageJson: (config) =>
    databasePackageJson(config, {
      scripts: DB_SCRIPTS,
      dependencies: ["drizzle-orm", "pg"],
      devDependencies: ["drizzle-kit", "@types/pg"],
    }),
  env: (config) => [
    ...(addonDocker.when(config)
      ? [
          {
            key: "DATABASE_URL",
            example: COMPOSE_LOCAL_URL,
            description: "Postgres connection string. Locally, with POSTGRES_APP_PASSWORD's value in it.",
          },
          ...COMPOSE_PASSWORDS,
        ]
      : [{ key: "DATABASE_URL", example: LOCAL_URL, description: "Postgres connection string." }]),
  ],
  slots,
  nextSteps,
};
