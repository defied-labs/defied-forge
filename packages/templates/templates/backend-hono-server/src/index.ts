import { serve } from "@hono/node-server";
import { Hono } from "hono";

// The API as its own server (apps/api), next to the web app. Add routes here or with app.route().
const app = new Hono();

app.get("/health", (c) => c.json({ ok: true }));

const port = Number(process.env.PORT ?? 4000);
serve({ fetch: app.fetch, port }, (info) => {
  console.log(`API listening on http://localhost:${info.port}`);
});
