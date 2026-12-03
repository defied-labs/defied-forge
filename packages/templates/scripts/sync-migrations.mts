/**
 * Regenerates the initial migrations shipped to generated projects (templates/migrations-<dialect>/drizzle) with the
 * pinned drizzle-kit, from Better Auth's tables:
 *   pnpm --filter @defied-forge/templates sync:migrations
 *
 * Runs at template-build time (network: installs drizzle-kit in a temp folder), never inside `forge create`.
 * Commit the result and src/migrations.lock.json. The templates test fails when an auth schema changes without this.
 */
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { MIGRATION_DIALECTS, type MigrationDialect, migrationInputHash } from "../src/migrations.ts";
import { VERSIONS } from "../src/versions.ts";

const templates = fileURLToPath(new URL("../templates", import.meta.url));
const lockPath = fileURLToPath(new URL("../src/migrations.lock.json", import.meta.url));

function run(command: string, args: string[], cwd: string): void {
  const result = spawnSync(command, args, { cwd, encoding: "utf8", shell: process.platform === "win32" });
  if (result.status !== 0) throw new Error(`${command} ${args.join(" ")} failed:\n${result.stdout}\n${result.stderr}`);
}

function generate(dialect: MigrationDialect): string {
  const { drizzle, schemaTemplate } = MIGRATION_DIALECTS[dialect];
  const schema = readFileSync(join(templates, schemaTemplate, "src/db/auth-schema.ts"), "utf8");
  const dir = mkdtempSync(join(tmpdir(), `forge-migrations-${dialect}-`));
  try {
    writeFileSync(
      join(dir, "package.json"),
      JSON.stringify({ name: "forge-migrations", private: true, type: "module" }),
    );
    writeFileSync(join(dir, "schema.ts"), schema);
    writeFileSync(
      join(dir, "drizzle.config.ts"),
      `import { defineConfig } from "drizzle-kit";\nexport default defineConfig({ dialect: "${drizzle}", schema: "./schema.ts", out: "./drizzle" });\n`,
    );
    run(
      "npm",
      [
        "install",
        "--no-audit",
        "--no-fund",
        "--silent",
        `drizzle-orm@${VERSIONS["drizzle-orm"]}`,
        `drizzle-kit@${VERSIONS["drizzle-kit"]}`,
      ],
      dir,
    );
    run("npx", ["drizzle-kit", "generate", "--name", "init"], dir);
    const target = join(templates, `migrations-${dialect}`, "drizzle");
    rmSync(target, { recursive: true, force: true });
    cpSync(join(dir, "drizzle"), target, { recursive: true });
    return migrationInputHash(dialect, schema, VERSIONS);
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
