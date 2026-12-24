import { createServer, type IncomingMessage, type Server } from "node:http";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getApiHealth } from "./api";

// A real HTTP server on a free port stands in for the API (apps/api): no mocked fetch.
let server: Server | undefined;
const paths: string[] = [];

async function serveApi(status: number, body: string, contentType = "application/json"): Promise<string> {
  server = createServer((request: IncomingMessage, response) => {
    paths.push(request.url ?? "");
    response.writeHead(status, { "content-type": contentType });
    response.end(body);
  });
  await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  return `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;
}

afterEach(async () => {
  vi.unstubAllEnvs();
  paths.length = 0;
  const running = server;
  server = undefined;
  if (running) await new Promise((resolve) => running.close(resolve));
});

describe("getApiHealth", () => {
  it("returns the API's answer to GET /health", async () => {
    vi.stubEnv("API_URL", await serveApi(200, JSON.stringify({ ok: true, database: "up" })));
    expect(await getApiHealth()).toEqual({ ok: true, database: "up" });
    expect(paths).toEqual(["/health"]);
  });

  it("passes on the API's own report when its database is down", async () => {
    vi.stubEnv("API_URL", await serveApi(503, JSON.stringify({ ok: false, database: "down" })));
    expect(await getApiHealth()).toEqual({ ok: false, database: "down" });
  });

  it("returns null without API_URL", async () => {
    vi.stubEnv("API_URL", "");
    expect(await getApiHealth()).toBeNull();
  });

  it("returns null when nothing listens there", async () => {
    const base = await serveApi(200, "{}");
    await new Promise((resolve) => server?.close(resolve));
    server = undefined;
    vi.stubEnv("API_URL", base);
    expect(await getApiHealth()).toBeNull();
  });

  it("returns null when something else answers (a proxy's HTML error page)", async () => {
    vi.stubEnv("API_URL", await serveApi(502, "<html>Bad Gateway</html>", "text/html"));
    expect(await getApiHealth()).toBeNull();
  });
});
