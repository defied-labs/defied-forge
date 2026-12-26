/**
 * Regenerates the initial migrations shipped to generated projects (templates/migrations-<dialect>/drizzle) with the
 * pinned drizzle-kit, from Better Auth's tables:
 *   pnpm --filter @defied-forge/templates sync:migrations
 *
 * Runs at template-build time (network: installs drizzle-kit from sync-tools/drizzle's lockfile in a temp folder, no
 * install scripts, no token in its environment), never inside `forge create`.
 * Commit the result and src/migrations.lock.json. The templates test fails when an auth schema changes without this.
 */
import { cpSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { collectTemplateFiles } from "../src/embed.ts";
import { filesHash } from "../src/files-hash.ts";
import { MIGRATION_DIALECTS, type MigrationDialect, migrationInputHash } from "../src/migrations.ts";
import { installTool, runTool } from "../src/sync-tools.ts";
import { VERSIONS } from "../src/versions.ts";

const templates = fileURLToPath(new URL("../templates", import.meta.url));
const lockPath = fileURLToPath(new URL("../src/migrations.lock.json", import.meta.url));

function generate(dialect: MigrationDialect): { input: string; sql: string } {
  const { drizzle, schemaTemplate } = MIGRATION_DIALECTS[dialect];
  const schema = readFileSync(join(templates, schemaTemplate, "src/db/auth-schema.ts"), "utf8");
  // The tool's own folder is the scratch project: schema.ts and the config resolve drizzle-orm/drizzle-kit from it.
  const dir = installTool("drizzle");
  try {
    writeFileSync(join(dir, "schema.ts"), schema);
    writeFileSync(
      join(dir, "drizzle.config.ts"),
      `import { defineConfig } from "drizzle-kit";\nexport default defineConfig({ dialect: "${drizzle}", schema: "./schema.ts", out: "./drizzle" });\n`,
    );
    runTool(dir, "drizzle-kit", ["generate", "--name", "init"], dir);
    const target = join(templates, `migrations-${dialect}`, "drizzle");
    rmSync(target, { recursive: true, force: true });
    cpSync(join(dir, "drizzle"), target, { recursive: true });
    return {
      input: migrationInputHash(dialect, schema, VERSIONS),
      // The files as embed ships them (src/generated/files.ts), which the templates test hashes again.
      sql: filesHash(collectTemplateFiles(templates)[`migrations-${dialect}`] ?? {}),
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const lock = Object.fromEntries(
  (Object.keys(MIGRATION_DIALECTS) as MigrationDialect[]).map((dialect) => [dialect, generate(dialect)]),
);
writeFileSync(lockPath, `${JSON.stringify(lock, null, 2)}\n`);
console.log(
  `Generated migrations with drizzle-kit@${VERSIONS["drizzle-kit"]}: ${Object.keys(lock).join(", ")}. Now run embed.`,
);
