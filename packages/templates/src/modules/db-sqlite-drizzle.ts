import type { Module, NextStep } from "@defied-forge/generator";
import type { ProjectConfig } from "@defied-forge/stack-config";
import { TEMPLATE_FILES } from "../generated/files";
import { PACKAGE_MANAGERS } from "../package-managers";
import { README_SQLITE } from "../readme";
import { addonDocker } from "./addons";
import { authBetterAuth } from "./auth-better-auth";
import { migrateWorkingDir } from "./db-postgres-drizzle";

/** Inside the container the database lives on a named volume, owned by the app's non-root user (uid 1001). */
// The runner creates the folder too, so a plain `docker run -v ...:/app/data` starts with the right owner.
const CONTAINER_URL = "file:/app/data/app.db";
const DATA_DIR = "RUN mkdir -p /app/data && chown 1001:1001 /app/data";

// Runs as root (the build stage's package manager cache lives there), then hands the files to the app's user.
const composeService = (pushCommand: string, workingDir: string) => `# One-shot: creates/updates the tables before the app starts (development schema sync).
migrate:
  build:
    context: .
    target: build
${workingDir}  command: ["sh", "-c", "${pushCommand} && chown -R 1001:1001 /app/data"]
  environment:
    DATABASE_URL: ${CONTAINER_URL}
  volumes:
    - sqlite:/app/data`;

const COMPOSE_APP = `environment:
  DATABASE_URL: ${CONTAINER_URL}
volumes:
  - sqlite:/app/data
depends_on:
  migrate:
    condition: service_completed_successfully`;

function slots(config: ProjectConfig): Record<string, string> {
  const fills: Record<string, string> = {
    "home-included": '"Drizzle ORM on SQLite (libSQL, src/db)",',
    "readme-sections": README_SQLITE,
    gitignore: "# Local SQLite database\nlocal.db*",
  };
  if (!authBetterAuth.when(config)) fills["schema-exports"] = "export {};";
  if (addonDocker.when(config)) {
    fills["compose-services"] = composeService(PACKAGE_MANAGERS[config.packageManager].shellRun("db:push", "--force"), migrateWorkingDir(config));
    fills["compose-app"] = COMPOSE_APP;
    fills["compose-volumes"] = "volumes:\n  sqlite:";
    fills["docker-runner"] = DATA_DIR;
  }
  return fills;
}

const nextSteps = (): NextStep[] => [{ script: "db:push", note: "create the tables in local.db" }];

/** Drizzle ORM on SQLite through libSQL (@libsql/client): a local file, no server to run. */
export const dbSqliteDrizzle: Module = {
  id: "db/sqlite-drizzle",
  when: (config) => config.database === "sqlite-drizzle",
  implements: () => ["database:sqlite-drizzle"],
  files: { web: TEMPLATE_FILES["db-sqlite-drizzle"] },
  packageJson: {
    web: {
      scripts: {
        "db:push": "drizzle-kit push",
        "db:generate": "drizzle-kit generate",
        "db:migrate": "drizzle-kit migrate",
        "db:studio": "drizzle-kit studio",
      },
      dependencies: ["drizzle-orm", "@libsql/client"],
      devDependencies: ["drizzle-kit"],
    },
  },
  env: [{ key: "DATABASE_URL", example: "file:local.db", description: "SQLite database: a local file, or a libsql:// URL." }],
  slots,
  nextSteps,
};
