import type { Module } from "@defied-forge/generator";
import type { ProjectConfig } from "@defied-forge/stack-config";
import { TEMPLATE_FILES } from "../generated/files";
import { README_AUTH } from "../readme";
import { inDatabase, usesDbPackage } from "./db-package";

/**
 * Where auth.ts imports the database from. Separate slots because Biome sorts `@repo/db` (a package) before
 * `better-auth`, and `@/db` (the app's alias) after it.
 */
function databaseImports(config: ProjectConfig): Record<string, string> {
  return usesDbPackage(config)
    ? { "auth-db-imports-first": 'import { db } from "@repo/db";\nimport * as schema from "@repo/db/schema";' }
    : { "auth-db-imports": 'import { db } from "@/db";\nimport * as schema from "@/db/schema";' };
}

/** Better Auth's Drizzle provider for each database it can run on. */
const PROVIDER: Partial<Record<ProjectConfig["database"], string>> = { "postgres-drizzle": "pg", "sqlite-drizzle": "sqlite" };

/**
 * Better Auth with email + password on the project's Drizzle database: server instance,
 * /api/auth route, client, sign-in/sign-up pages and the session on the home page.
 * The tables come from the matching schema module below.
 */
export const authBetterAuth: Module = {
  id: "auth/better-auth",
  when: (config) => config.auth === "better-auth" && PROVIDER[config.database] !== undefined,
  implements: () => ["auth:better-auth"],
  files: { web: TEMPLATE_FILES["auth-better-auth"] },
  // drizzle-orm: the adapter's peer, resolved from the web app (in a Turborepo the drivers live in @repo/db).
  packageJson: (config) => ({ web: { dependencies: ["better-auth", ...(usesDbPackage(config) ? ["drizzle-orm"] : [])] } }),
  env: [
    {
      key: "BETTER_AUTH_SECRET",
      example: "",
      description: "Signs sessions and cookies. Generate one with `openssl rand -base64 32`; never commit the real value.",
      local: "secret",
    },
    {
      key: "BETTER_AUTH_URL",
      example: "http://localhost:3000",
      description: "Public URL of the app (Better Auth's base URL). Required in production, with https.",
    },
    {
      key: "AUTH_IP_HEADER",
      example: "",
      description: "Header holding the real client IP for rate limiting, set by your proxy/CDN (e.g. cf-connecting-ip). Empty: x-forwarded-for.",
    },
    {
      key: "TRUSTED_PROXIES",
      example: "",
      description: "Comma-separated IPs/CIDRs of proxies that append to x-forwarded-for (e.g. your load balancer). Empty: none.",
    },
  ],
  slots: (config) => ({
    ...databaseImports(config),
    "auth-database": `database: drizzleAdapter(db, { provider: "${PROVIDER[config.database]}", schema }),`,
    "schema-exports": 'export * from "./auth-schema";',
    "home-imports": 'import { AuthStatus } from "@/components/auth/auth-status";',
    "home-actions": "<AuthStatus />",
    "home-included": '"Better Auth: email and password sign-in",',
    "readme-sections": README_AUTH,
  }),
};

/** Better Auth's tables for Postgres (pg-core types). */
export const authSchemaPg: Module = {
  id: "auth/better-auth-schema-pg",
  when: (config) => authBetterAuth.when(config) && config.database === "postgres-drizzle",
  implements: () => [],
  files: (config) => inDatabase(config, TEMPLATE_FILES["auth-schema-pg"]),
};

/** Better Auth's tables for SQLite (sqlite-core: integer-backed booleans and timestamps). */
export const authSchemaSqlite: Module = {
  id: "auth/better-auth-schema-sqlite",
  when: (config) => authBetterAuth.when(config) && config.database === "sqlite-drizzle",
  implements: () => [],
  files: (config) => inDatabase(config, TEMPLATE_FILES["auth-schema-sqlite"]),
};
