import "./env.js";
import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { health } from "./health.js";

// The API as its own server (apps/api), next to the web app. Add routes here or with app.route().
const app = new Hono();

app.get("/health", async (c) => {
  const status = await health();
  return c.json(status, status.ok ? 200 : 503);
});

// API_PORT, not PORT: in development the root .env is shared with the web app, whose port is PORT. In production
// PORT is the fallback, for hosts that inject it (Heroku, Cloud Run, Railway).
const port = Number(process.env.API_PORT || (process.env.NODE_ENV === "production" && process.env.PORT) || 4000);
// This machine only, unless NODE_ENV is production (the Dockerfile sets it): `dev` isn't reachable from the network.
// 127.0.0.1, not localhost: in a container without IPv6, localhost is ::1 here but 127.0.0.1 for the web app's fetch.
const hostname = process.env.NODE_ENV === "production" ? undefined : "127.0.0.1";
serve({ fetch: app.fetch, port, hostname }, (info) => {
  console.log(`API listening on http://localhost:${info.port}`);
});
