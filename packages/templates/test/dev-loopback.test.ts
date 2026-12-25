// @vitest-environment node
import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import { connect, createServer, type Server } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
// The generated app's own module (copied verbatim into every auth project), tested as it ships.
import { devLoopbackProblem } from "../templates/auth-better-auth/src/lib/dev-loopback";

const cleanup: Array<() => void> = [];
afterEach(() => {
  for (const close of cleanup.splice(0)) close();
});

/** A server in this process, standing in for Next: answers "next" on every connection. */
async function next(host: string, port = 0): Promise<Server> {
  // The guard's probe hangs up without reading: a reset connection on Linux, which Next's server handles too.
  const server = createServer((socket) => socket.on("error", () => {}).end("next"));
  server.listen({ host, port, exclusive: true });
  await once(server, "listening");
  cleanup.push(() => server.close());
  return server;
}

const portOf = (server: Server) => (server.address() as { port: number }).port;

/** What a connection to host:port reads, or the error code. */
function read(host: string, port: number): Promise<string> {
  return new Promise((resolve) => {
    let data = "";
    const socket = connect({ host, port });
    socket.on("data", (chunk) => {
      data += chunk.toString();
    });
    socket.on("end", () => resolve(data));
    socket.on("error", (error: NodeJS.ErrnoException) => resolve(error.code ?? error.message));
  });
}

/** Another process listening on host:port (a squatter): resolves once it listens. */
async function squatter(host: string, port: number): Promise<ChildProcess> {
  const child = spawn(
    process.execPath,
    [
      "-e",
      `require("node:net").createServer((s) => s.end("squatter")).listen({ host: ${JSON.stringify(host)}, port: ${port} }, () => console.log("up"))`,
    ],
    { stdio: ["ignore", "pipe", "inherit"] },
  );
  cleanup.push(() => child.kill());
  await once(child.stdout as NodeJS.ReadableStream, "data");
  return child;
}

const ipv6 = await new Promise<boolean>((resolve) => {
  const probe = createServer().listen({ host: "::1", port: 0 }, () => probe.close(() => resolve(true)));
  probe.on("error", () => resolve(false));
});

describe("devLoopbackProblem (generated src/lib/dev-loopback.ts)", () => {
  it.runIf(ipv6).each([
    ["127.0.0.1", "::1"],
    ["::1", "127.0.0.1"],
  ])("Next on %s only: the other loopback address (%s) is held and forwarded to Next", async (on, other) => {
    const port = portOf(await next(on));
    expect(await read(other, port)).toBe("ECONNREFUSED");
    expect(await devLoopbackProblem(port)).toBeUndefined();
    expect(await read(other, port)).toBe("next");
    expect(await read(on, port)).toBe("next");
    // Called again (instrumentation re-run): both are this process's now, nothing to do, no error.
    expect(await devLoopbackProblem(port)).toBeUndefined();
  });

  it.runIf(ipv6).each([
    ["127.0.0.1", "::1", "[::1]"],
    ["::1", "127.0.0.1", "127.0.0.1"],
  ])("Next on %s, another process on %s: reported, and the squatter keeps it", async (on, other, shown) => {
    const port = portOf(await next(on));
    await squatter(other, port);
    expect(await devLoopbackProblem(port)).toMatch(
      new RegExp(`^next dev: another process is listening on ${shown.replace(/[[\].]/g, "\\$&")}:${port}, `),
    );
  });

  // A client on the network could send Host: localhost and X-Forwarded-For: 127.0.0.1: only the socket tells (red-team).
  it.each([
    ["::", "plain next dev, -H ::"],
    ["0.0.0.0", "-H 0.0.0.0"],
  ])("Next on every interface (%s, %s): dev stops", async (host) => {
    const port = portOf(await next(host));
    expect(await devLoopbackProblem(port)).toMatch(/^next dev listens beyond this machine \(every interface\)/);
  });

  it("Next on no loopback address (-H <network address>): dev stops, nothing is held", async () => {
    const free = await next("127.0.0.1");
    const port = portOf(free);
    await new Promise((resolve) => free.close(resolve));
    expect(await devLoopbackProblem(port)).toMatch(/^next dev listens beyond this machine \(not on localhost\)/);
    expect(await read("127.0.0.1", port)).toBe("ECONNREFUSED");
  });

  it.each([Number.NaN, 0, -1, 1.5, 65536])("an unusable PORT (%s) stops dev: nothing can be checked", async (port) => {
    expect(await devLoopbackProblem(port)).toMatch(/^next dev: PORT is .*, not a port/);
  });
});
