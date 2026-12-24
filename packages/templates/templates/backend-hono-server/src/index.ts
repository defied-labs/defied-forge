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

const port = Number(process.env.PORT ?? 4000);
// This machine only, unless NODE_ENV is production (the Dockerfile sets it): `dev` isn't reachable from the network.
const hostname = process.env.NODE_ENV === "production" ? undefined : "localhost";
serve({ fetch: app.fetch, port, hostname }, (info) => {
  console.log(`API listening on http://localhost:${info.port}`);
});
