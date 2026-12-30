import type { Module, NextStep } from "@defied-forge/generator";
import type { ProjectConfig } from "@defied-forge/stack-config";
import { TEMPLATE_FILES } from "../generated/files";
import { PACKAGE_MANAGERS } from "../package-managers";
import { readmeSqlite } from "../readme";
import { addonDocker } from "./addons";
import { authBetterAuth } from "./auth-better-auth";
import { composeDatabase } from "./db-compose";
import { databaseFiles, databasePackageJson, usesDbPackage } from "./db-package";
import { DB_SCRIPTS, migrateWorkingDir } from "./db-postgres-drizzle";

/** Inside the container the database lives on a named volume, owned by the app's non-root user (uid 1001). */
// The runner creates the folder too, so a plain `docker run -v ...:/app/data` starts with the right owner.
const DATA_DIR = "RUN mkdir -p /app/data && chown 1001:1001 /app/data";

// Runs as root (the build stage's package manager cache lives there), then hands the files to uid 1001.
const composeService = (
  migrateCommand: string,
  workingDir: string,
) => `# One-shot: applies the migrations before the app starts.
migrate:
  build:
    context: .
    target: build
${workingDir}  command: ["sh", "-c", "${migrateCommand} && chown -R 1001:1001 /app/data"]
  environment:
    DATABASE_URL: file:/app/data/app.db
  volumes:
    - sqlite:/app/data`;

function slots(config: ProjectConfig): Record<string, string> {
  const fills: Record<string, string> = {
    "home-included": usesDbPackage(config)
      ? '"Drizzle ORM on SQLite (libSQL, packages/db)",'
      : '"Drizzle ORM on SQLite (libSQL, src/db)",',
    "readme-sections": readmeSqlite(config),
    gitignore: "# Local SQLite database and its copies (not source files)\nlocal.db*\n!local.db*.ts\n!local.db*.tsx",
  };
  if (!authBetterAuth.when(config)) fills["schema-exports"] = "export {};";
  const compose = composeDatabase(config);
  if (addonDocker.when(config) && compose) {
    fills["compose-services"] = composeService(
      PACKAGE_MANAGERS[config.packageManager].shellRun("db:migrate"),
      migrateWorkingDir(config),
    );
    fills["compose-app-env"] = compose.environment;
    fills["compose-app"] = compose.rest;
    fills["compose-volumes"] = "volumes:\n  sqlite:";
    fills["docker-runner"] = DATA_DIR;
  }
  return fills;
}

const nextSteps = (): NextStep[] => [{ script: "db:migrate", note: "create the tables in local.db" }];

/** Drizzle ORM on SQLite through libSQL (@libsql/client): a local file, no server to run. */
export const dbSqliteDrizzle: Module = {
  id: "db/sqlite-drizzle",
  when: (config) => config.database === "sqlite-drizzle",
  implements: () => ["database:sqlite-drizzle"],
  files: (config) => databaseFiles(config, TEMPLATE_FILES["db-sqlite-drizzle"], "sqlite"),
  packageJson: (config) =>
    databasePackageJson(config, {
      scripts: DB_SCRIPTS,
      dependencies: ["drizzle-orm", "@libsql/client"],
      devDependencies: ["drizzle-kit"],
    }),
  env: (config) => [
    {
      key: "DATABASE_URL",
      // Relative to each app's folder: apps/web, apps/api and packages/db are all two levels below the root.
      example: usesDbPackage(config) ? "file:../../local.db" : "file:local.db",
      description: "SQLite database: a local file, or a libsql:// URL.",
    },
  ],
  slots,
  nextSteps,
};
