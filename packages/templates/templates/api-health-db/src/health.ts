import { ping } from "@repo/db";

export type Health = { ok: boolean; database: "up" | "down" };

/** What GET /health reports: the API is up and can reach the shared database (packages/db). */
export async function health(): Promise<Health> {
  const database = await ping();
  return { ok: database, database: database ? "up" : "down" };
}
