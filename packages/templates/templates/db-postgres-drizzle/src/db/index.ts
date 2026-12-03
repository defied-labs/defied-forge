import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

// One pool per server process, reused across dev hot reloads. It connects on the
// first query, so `next build` and `docker build` never need a database.
const globalForDb = globalThis as typeof globalThis & { forgePool?: Pool };
const pool = globalForDb.forgePool ?? new Pool({ connectionString: process.env.DATABASE_URL });
if (process.env.NODE_ENV !== "production") globalForDb.forgePool = pool;

export const db = drizzle({ client: pool, schema });

/** True when the database answers. Health checks use it. */
export async function ping(): Promise<boolean> {
  try {
    await db.execute(sql`select 1`);
    return true;
  } catch (error) {
    // Logged, not thrown: health checks report "down", the reason (refused, auth, missing database) is in the server log.
    console.error("Database ping failed:", error instanceof Error ? error.message : error);
    return false;
  }
}
