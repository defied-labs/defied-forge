import { Hono } from "hono";
import { handle } from "hono/vercel";

// The whole API is one Hono app mounted under /api, running inside Next (same process, port and deploy).
// More specific Next routes (e.g. /api/auth) take precedence over this catch-all.
const app = new Hono().basePath("/api");

app.get("/health", (c) => c.json({ ok: true }));

export const GET = handle(app);
export const POST = handle(app);
export const PUT = handle(app);
export const PATCH = handle(app);
export const DELETE = handle(app);
