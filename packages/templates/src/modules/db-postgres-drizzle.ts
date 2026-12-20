import type { Module, NextStep } from "@defied-forge/generator";
import type { ProjectConfig } from "@defied-forge/stack-config";
import { TEMPLATE_FILES } from "../generated/files";
import { PACKAGE_MANAGERS } from "../package-managers";
import { README_DATABASE } from "../readme";
import { addonDocker } from "./addons";
import { authBetterAuth } from "./auth-better-auth";
import { composeDatabase } from "./db-compose";
import { databaseFiles, databasePackageJson, usesDbPackage } from "./db-package";

/** drizzle-kit scripts, wherever drizzle.config.ts lives (the app, or packages/db). */
export const DB_SCRIPTS = {
  "db:push": "drizzle-kit push",
  "db:generate": "drizzle-kit generate",
  "db:migrate": "drizzle-kit migrate",
  "db:studio": "drizzle-kit studio",
};

/** Local development database (compose service below). Credentials are for local use only. */
const LOCAL_URL = "postgres://postgres:postgres@localhost:5432/app";

const composeService = (migrateCommand: string, workingDir: string) => `db:
  image: postgres:17-alpine
  environment:
    POSTGRES_USER: postgres
    POSTGRES_PASSWORD: postgres
    POSTGRES_DB: app
  ports:
    # Local machine only: the app container reaches it as db:5432 without this.
    - "127.0.0.1:5432:5432"
  volumes:
    - pgdata:/var/lib/postgresql/data
  healthcheck:
    # TCP, not the socket: on first start the image runs a socket-only init server, then restarts it.
    test: ["CMD-SHELL", "pg_isready -h 127.0.0.1 -U postgres -d app"]
    interval: 2s
    timeout: 5s
    retries: 15
# One-shot: creates/updates the tables before the app starts (development schema sync).
migrate:
  build:
    context: .
    target: build
${workingDir}  command: ${migrateCommand}
  environment:
    DATABASE_URL: postgres://postgres:postgres@db:5432/app
  depends_on:
    db:
      condition: service_healthy`;

/** In the monorepo the schema push runs inside packages/db, where drizzle.config.ts lives. */
export const migrateWorkingDir = (config: ProjectConfig) =>
  usesDbPackage(config) ? "  working_dir: /app/packages/db\n" : "";

/** Slot fills that depend on which other modules are selected (filling an undeclared slot is an error). */
function slots(config: ProjectConfig): Record<string, string> {
  const fills: Record<string, string> = {
    "home-included": usesDbPackage(config)
      ? '"Drizzle ORM on PostgreSQL (packages/db)",'
      : '"Drizzle ORM on PostgreSQL (src/db)",',
    "readme-sections": README_DATABASE(addonDocker.when(config), usesDbPackage(config)),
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
    fills["compose-volumes"] = "volumes:\n  pgdata:";
  }
  return fills;
}

function nextSteps(config: ProjectConfig): NextStep[] {
  const database: NextStep = addonDocker.when(config)
    ? { command: "docker compose up -d db", note: "start Postgres" }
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
  env: [{ key: "DATABASE_URL", example: LOCAL_URL, description: "Postgres connection string." }],
  slots,
  nextSteps,
};
