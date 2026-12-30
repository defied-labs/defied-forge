import type { Module } from "@defied-forge/generator";
import type { ProjectConfig } from "@defied-forge/stack-config";
import { TEMPLATE_FILES } from "../generated/files";
import { readmeAuth } from "../readme";
import { UI_LAYERS } from "../ui";
import { inDatabase, usesDbPackage } from "./db-package";

const PACKAGE_IMPORTS = 'import { db } from "@repo/db";\nimport * as schema from "@repo/db/schema";';
const APP_IMPORTS = 'import { db } from "@/db";\nimport * as schema from "@/db/schema";';

/**
 * Where auth.ts and unverified-accounts.ts import the database from. Separate slots because Biome sorts `@repo/db` (a package) before
 * `better-auth` and `drizzle-orm`, and `@/db` (the app's alias) after it.
 */
function databaseImports(config: ProjectConfig): Record<string, string> {
  return usesDbPackage(config)
    ? { "auth-db-imports-first": PACKAGE_IMPORTS, "unverified-db-imports-first": PACKAGE_IMPORTS }
    : { "auth-db-imports": APP_IMPORTS, "unverified-db-imports": APP_IMPORTS };
}

/**
 * OAuth credentials, empty by default: each provider turns on when both its ID and secret are set (src/lib/oauth.ts),
 * so OAuth is not a menu option and doesn't multiply the build matrix.
 */
const OAUTH_ENV = [
  { name: "GitHub", prefix: "GITHUB", id: "github", console: "https://github.com/settings/developers" },
  { name: "Google", prefix: "GOOGLE", id: "google", console: "https://console.cloud.google.com/apis/credentials" },
].flatMap(({ name, prefix, id, console: url }) => [
  {
    key: `${prefix}_CLIENT_ID`,
    example: "",
    description: `${name} sign-in (optional, with ${prefix}_CLIENT_SECRET). Create an OAuth app at ${url}; callback URL: http://localhost:3000/api/auth/callback/${id}.`,
  },
  {
    key: `${prefix}_CLIENT_SECRET`,
    example: "",
    description: `${name} OAuth client secret. Never commit the real value.`,
  },
]);

/** Better Auth's Drizzle provider for each database it can run on. */
const PROVIDER: Partial<Record<ProjectConfig["database"], string>> = {
  "postgres-drizzle": "pg",
  "sqlite-drizzle": "sqlite",
};

/**
 * Better Auth with email + password (and GitHub/Google when their credentials are set) on the project's Drizzle database: server instance,
 * /api/auth route, client, sign-in/sign-up pages and the session on the home page.
 * The tables come from the matching schema module below.
 */
const authFiles = (config: ProjectConfig) =>
  Object.fromEntries(
    Object.entries(TEMPLATE_FILES["auth-better-auth"]).filter(
      ([path]) => !path.endsWith(".test.ts") || config.addons.includes("vitest"),
    ),
  );

export const authBetterAuth: Module = {
  id: "auth/better-auth",
  when: (config) => config.auth === "better-auth" && PROVIDER[config.database] !== undefined,
  implements: () => ["auth:better-auth"],
  // Logic (lib, route, pages, hooks) is shared; the form, status and sign-out button are drawn by the UI library.
  // Its tests (the production guards', the email sender's) ship only with Vitest, which runs them.
  files: (config) => ({ web: { ...authFiles(config), ...UI_LAYERS[config.ui].auth } }),
  // drizzle-orm: the adapter's peer, resolved from the web app (in a Turborepo the drivers live in @repo/db).
  packageJson: (config) => ({
    web: { dependencies: ["better-auth", "@better-auth/core", ...(usesDbPackage(config) ? ["drizzle-orm"] : [])] },
  }),
  env: [
    {
      key: "BETTER_AUTH_SECRET",
      example: "",
      description:
        "Signs sessions and cookies, at least 32 characters. Generate one with `openssl rand -base64 32`; never commit the real value.",
      local: "secret",
    },
    {
      key: "BETTER_AUTH_URL",
      example: "http://localhost:3000",
      description:
        "Public URL of the app (Better Auth's base URL). Required in production, with https (http only for localhost).",
    },
    {
      key: "AUTH_IP_HEADER",
      example: "",
      description:
        "Header where your proxy/CDN puts the client IP, one address (e.g. cf-connecting-ip, x-real-ip), for rate limiting. In production this or TRUSTED_PROXIES is required (README, Deploying). The local .env says x-forwarded-for: accepted only while BETTER_AUTH_URL is on localhost; on a server it needs TRUSTED_PROXIES.",
      local: { value: "x-forwarded-for" },
    },
    {
      key: "TRUSTED_PROXIES",
      example: "",
      description:
        "Comma-separated IPs/CIDR ranges (at least /8 IPv4, /29 IPv6) of every proxy that appends to x-forwarded-for, CDN included. In production this or AUTH_IP_HEADER is required (README, Deploying).",
    },
    {
      key: "RESEND_API_KEY",
      example: "",
      description:
        "Sends verification and password reset emails through Resend (https://resend.com/api-keys). Not set: they are printed to the server log on localhost, and not sent at all by a deployed app, where nobody can then verify an address or reset a password. Never commit the real value.",
    },
    {
      key: "EMAIL_FROM",
      example: "",
      description:
        "Sender of those emails, on a domain verified in Resend: hello@yourdomain.com or App <hello@yourdomain.com>. Required with RESEND_API_KEY.",
    },
    ...OAUTH_ENV,
  ],
  slots: (config) => ({
    ...databaseImports(config),
    "auth-database": `database: drizzleAdapter(db, { provider: "${PROVIDER[config.database]}", schema }),`,
    "schema-exports": 'export * from "./auth-schema";',
    "home-imports": 'import { AuthStatus } from "@/components/auth/auth-status";',
    "home-actions": "<AuthStatus />",
    "home-included": '"Better Auth: email and password, GitHub and Google when configured",',
    "readme-sections": readmeAuth(config),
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
