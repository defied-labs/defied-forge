import type { ProjectConfig } from "@defied-forge/stack-config";
import { PACKAGE_MANAGERS } from "./package-managers";
import { hasApiServer, hasAuth, hasDatabase, webPrefix } from "./stack-facts";
import { PRISM_CLI_VERSION } from "./versions";

/**
 * AGENTS.md (addon agent-rules): the per-option parts of templates/addon-agent-rules/AGENTS.md. Every command and path
 * named here must exist in the generated project: test/agent-rules.test.ts checks every stack.
 */

type Facts = Readonly<{
  config: ProjectConfig;
  /** Prefix of the Next.js app's files: "" or "apps/web/". */
  web: string;
  /** " from `apps/web`" in a monorepo: where per-app commands run. */
  fromWeb: string;
  run: (script: string) => string;
  hasDb: boolean;
  hasAuth: boolean;
  /** The API runs as its own server in apps/api (Turborepo with Hono or NestJS). */
  apiServer: boolean;
}>;

function facts(config: ProjectConfig): Facts {
  const monorepo = config.layout === "turborepo";
  return {
    config,
    web: webPrefix(config),
    fromWeb: monorepo ? " from `apps/web`" : "",
    run: (script) => `\`${PACKAGE_MANAGERS[config.packageManager].run} ${script}\``,
    hasDb: hasDatabase(config),
    hasAuth: hasAuth(config),
    apiServer: hasApiServer(config),
  };
}

const bullets = (lines: readonly (string | false)[]) =>
  lines
    .filter((line): line is string => line !== false)
    .map((line) => `- ${line}`)
    .join("\n");

function commands(f: Facts): string {
  const { config, run } = f;
  const pm = PACKAGE_MANAGERS[config.packageManager];
  const lint = config.lint !== "none";
  const tests = config.addons.includes("vitest");
  const list = bullets([
    `\`${pm.install}\` installs the dependencies.`,
    (f.hasDb || f.hasAuth || f.apiServer) &&
      'A fresh clone has no `.env`: README.md, "In a fresh clone", says how to make it from `.env.example`.',
    `${run("dev")} starts the app on http://localhost:3000${f.apiServer ? " and the API server next to it" : ""}.`,
    `${run("build")} builds for production; ${run("start")} serves the build.`,
    config.layout === "turborepo"
      ? `${run("check-types")} type-checks every package (the web app generates its route types first).`
      : `${run("check-types")} generates the route types and runs the type checker.`,
    config.lint === "biome" && `${run("lint")} checks lint and formatting (Biome); ${run("format")} fixes what it can.`,
    config.lint === "eslint" && `${run("lint")} runs ESLint and Prettier's check; ${run("format")} fixes formatting.`,
    tests && `${run("test")} runs the tests once (Vitest).`,
    f.hasDb && `${run("db:migrate")} applies the migrations; ${run("db:generate")} writes one after a schema change.`,
    f.hasDb &&
      config.database === "postgres-drizzle" &&
      config.addons.includes("docker") &&
      "`docker compose up -d --wait db` starts a local Postgres that matches `DATABASE_URL` in `.env` and returns once it accepts connections.",
  ]);
  const checks = [lint && run("lint"), run("check-types"), tests && run("test"), run("build")].filter(Boolean);
  return `${list}\n\nBefore you call a change done, run ${checks.join(", ")} and fix everything they report.`;
}

function apiPlace(f: Facts): string | false {
  const { config, web } = f;
  if (config.backend === "next") return `\`${web}src/app/api\`: the API, as Next.js route handlers.`;
  if (!f.apiServer) return "`src/app/api/[[...route]]/route.ts`: the API, one Hono app behind every `/api` route.";
  const entry =
    config.backend === "hono"
      ? "`apps/api/src/index.ts`: the API server (Hono)"
      : "`apps/api/src/main.ts` and `apps/api/src/app.module.ts`: the API server (NestJS)";
  return `${entry}. It loads the root \`.env\` through \`apps/api/src/env.ts\` (keep that the first import) and listens on \`API_PORT\` (default 4000; PORT is the web app's); the web app calls it through \`API_URL\` (\`apps/web/src/lib/api.ts\`).`;
}

function dbPlace(f: Facts): string | false {
  if (!f.hasDb) return false;
  const kind = f.config.database === "postgres-drizzle" ? "PostgreSQL" : "SQLite";
  if (f.config.layout !== "turborepo")
    return `\`src/db/schema.ts\`: the tables (Drizzle ORM, ${kind}); \`drizzle/\`: the migrations (\`drizzle.config.ts\` configures them).`;
  return `\`packages/db/src/schema.ts\`: the tables (Drizzle ORM, ${kind}), in the \`@repo/db\` package the apps import (built before they run); \`packages/db/drizzle\`: the migrations.`;
}

function layout(f: Facts): string {
  const { config, web } = f;
  const library = config.ui === "prism" ? "Defied Prism" : "shadcn/ui";
  return bullets([
    config.layout === "turborepo" &&
      "Turborepo: the Next.js app is in `apps/web`. Root `build`, `dev`, `start` and `check-types` run the script of the same name in every package that has it (`turbo run`). Shared code goes in a new package under packages/.",
    `\`${web}src/app\`: pages, layouts and route handlers (Next.js App Router).`,
    apiPlace(f),
    `\`${web}src/components\`: React components; \`${web}src/components/ui\`: the ${library} components.`,
    `\`${web}src/lib\`: code shared by pages and route handlers.`,
    dbPlace(f),
    f.hasAuth &&
      `\`${web}src/lib/auth.ts\`: Better Auth on the server; \`${web}src/lib/auth-client.ts\`: in client components; \`${web}src/components/auth\`: the forms and their hooks; \`${web}src/app/(auth)\`: the sign-in, sign-up and password reset pages.`,
    (f.hasDb || f.hasAuth || f.apiServer) &&
      "`.env.example`: every environment variable the project reads, with example values. Add new ones there too; the real values go in `.env` at the repository root.",
  ]);
}

function uiRule(f: Facts): string {
  const { config, web } = f;
  const pm = PACKAGE_MANAGERS[config.packageManager];
  if (config.ui === "prism")
    return `\`${web}src/components/ui\` is Defied Prism, copied in as source. Import from \`@/components/ui\`. For a component it doesn't have yet, run \`${pm.dlx} @defied/prism-cli@${PRISM_CLI_VERSION} add <name>\`${f.fromWeb} before writing one by hand (that version made the components here).`;
  return `\`${web}src/components/ui\` is shadcn/ui, copied in as source. Import each component from its file (\`@/components/ui/button\`). For one it doesn't have yet, run \`${pm.exec} shadcn add <name>\`${f.fromWeb} before writing one by hand.`;
}

function dbRules(f: Facts): (string | false)[] {
  if (!f.hasDb) return [];
  const schema = f.config.layout === "turborepo" ? "packages/db/src/schema.ts" : "src/db/schema.ts";
  return [
    `Change tables in \`${schema}\`, run ${f.run("db:generate")} and commit the new migration with the change. Apply migrations with ${f.run("db:migrate")}, never ${f.run("db:push")}: it changes the database without a migration, and the next migrate then fails on tables that already exist.`,
    "Query through Drizzle. For raw SQL use its `sql` template tag, never string concatenation.",
    "Don't run `drizzle-kit studio`: any website open in the browser can send it SQL.",
  ];
}

function authRules(f: Facts): (string | false)[] {
  if (!f.hasAuth) return [];
  const lib = `${f.web}src/lib`;
  return [
    `Read the session on the server in two steps, \`const requestHeaders = await headers();\` and then \`getAuth().api.getSession({ headers: requestHeaders })\`: awaiting \`headers()\` first keeps \`next build\` from creating Better Auth while it prerenders (it refuses to start without its secret). Check the session in every route handler and server action that needs a user, and never trust a user id the client sends.`,
    f.apiServer &&
      "`apps/api` doesn't read sessions: put endpoints that need a signed-in user in the web app (route handlers or server actions), or add session checks to the API before it serves them.",
    `In production the app refuses to start with unsafe auth settings (\`${lib}/auth-env.ts\`, run by \`${f.web}src/instrumentation.ts\`). Fix the environment; don't loosen the checks.`,
    `Keep \`requireEmailVerification: true\` and \`disabledPaths: ["/verify-email"]\` in \`${lib}/auth.ts\`: an email is verified only by its link together with the account's password (\`${lib}/verify-on-sign-in.ts\`). With the link alone, someone who registered another person's address would get a verified account when its owner opens the email. An account nobody verified is deleted after 24 hours (\`${lib}/unverified-accounts.ts\`): give every table that references \`user\` \`onDelete: "cascade"\`, and set \`emailVerified\` on users you import. Keep \`revokeSessionsOnPasswordReset: true\` too: a new password must sign out whoever had the old one.`,
    `The rate and size limits (\`${lib}/auth-rate-limit.ts\`, \`${lib}/auth-hooks.ts\`, \`${lib}/body-limit.ts\`, \`${lib}/email/email-limits.ts\`) are deliberate. Keep them, and give new public endpoints limits of their own.`,
  ];
}

function rules(f: Facts): string {
  const { config } = f;
  return bullets([
    uiRule(f),
    config.lint !== "none" && "Don't disable a lint rule or add an exclusion to make a check pass: fix the code.",
    config.addons.includes("vitest") &&
      (config.layout === "turborepo"
        ? "Tests sit next to the code in `apps/web` as `*.test.ts` (Vitest runs only there; other packages have no test runner yet). Add or update tests with every change; a test must fail when the behaviour it covers breaks."
        : "Tests sit next to the code as `*.test.ts`. Add or update tests with every change; a test must fail when the behaviour it covers breaks."),
    ...dbRules(f),
    ...authRules(f),
    config.addons.includes("docker") &&
      "`compose.yaml` is for local runs: its ports listen on 127.0.0.1 only. Secrets never go in `Dockerfile` or the image; they are passed at runtime.",
    config.addons.includes("github-actions") &&
      "`.github/workflows/ci.yml` runs the checks above on every push to `main` and every pull request. Keep it in step with the scripts, and pin any new action to a full commit SHA like the existing ones.",
  ]);
}

/** Slot fills for templates/addon-agent-rules/AGENTS.md. */
export function agentsSlots(config: ProjectConfig): Record<string, string> {
  const f = facts(config);
  return { "agents-commands": commands(f), "agents-layout": layout(f), "agents-rules": rules(f) };
}
