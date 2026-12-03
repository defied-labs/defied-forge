import { defineConfig } from "drizzle-kit";

// drizzle-kit doesn't read .env by itself. In CI and Docker the variables come from the environment.
try {
  process.loadEnvFile("__dotenvPath__");
} catch {
  // No .env file: use the environment as is.
}

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set: copy .env.example to .env, or export it.");

export default defineConfig({
  // libSQL (SQLite) through @libsql/client: local files ("file:local.db") and Turso URLs both work.
  dialect: "turso",
  schema: "__drizzleSchema__",
  out: "./drizzle",
  dbCredentials: { url },
});
