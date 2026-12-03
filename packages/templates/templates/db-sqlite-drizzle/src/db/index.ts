import { createClient } from "@libsql/client";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/libsql";
import * as schema from "./schema";

function createDb() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set: copy .env.example to .env, or export it.");
  return drizzle({ client: createClient({ url }), schema });
}

type Db = ReturnType<typeof createDb>;

// One connection per server process, reused across dev hot reloads.
const globalForDb = globalThis as typeof globalThis & { forgeDb?: Db };

/**
 * Opens the database on first use, not on import: libSQL creates the file as soon as a client
 * exists, and `next build` / `docker build` import this module without a database.
 */
export const db = new Proxy({} as Db, {
  get(_target, property) {
    globalForDb.forgeDb ??= createDb();
    const value = Reflect.get(globalForDb.forgeDb, property);
    return typeof value === "function" ? value.bind(globalForDb.forgeDb) : value;
  },
});

/** True when the database answers. Health checks use it. */
export async function ping(): Promise<boolean> {
  try {
    await db.run(sql`select 1`);
    return true;
  } catch (error) {
    // Logged, not thrown: health checks report "down", the reason (refused, auth, missing database) is in the server log.
    console.error("Database ping failed:", error instanceof Error ? error.message : error);
    return false;
  }
}
