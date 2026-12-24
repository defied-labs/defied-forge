// With auth, `next dev` (rate limiting and the production checks off) must stay on this machine. Under next dev,
// instrumentation calls this with Next's port. Next must listen on loopback only (not -H 0.0.0.0, a network address or
// plain `next dev`, which takes every interface), or dev stops. `next dev -H localhost` listens on one loopback address
// (::1 or 127.0.0.1, whichever localhost resolves to first); the other stays free on the same port, and any local
// process could take it: a browser that resolves localhost there would send it OAuth callbacks and verification links.
// This takes that address itself and forwards it to Next, or stops dev when another process already has it.
import { subscribe, unsubscribe } from "node:diagnostics_channel";
import { connect, createServer, type Server, type Socket } from "node:net";

const LOOPBACKS = ["127.0.0.1", "::1"] as const;
const PROBE_MS = 2000;

const unmapped = (address: string | undefined) => address?.replace(/^::ffff:/i, "");

/**
 * Connects to address:port. If a server in this process accepts it (Next's own), resolves with the address that server
 * listens on ("::" for every interface); otherwise (another process, or nobody) with undefined.
 */
function listenAddressHere(address: string, port: number): Promise<string | undefined> {
  return new Promise((resolve) => {
    // Connections a server in this process accepted on `port`, by the client's port: their client and listen addresses.
    const accepted = new Map<number, { from?: string; listen?: string }>();
    const client = connect({ host: address, port });
    let settled = false;
    const finish = (listen: string | undefined) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      unsubscribe("net.server.socket", onAccept);
      client.destroy();
      resolve(listen);
    };
    const check = () => {
      const match = client.localPort === undefined ? undefined : accepted.get(client.localPort);
      if (match && match.from === unmapped(client.localAddress)) finish(match.listen ?? "unknown");
    };
    // Published when a server in this process accepts a connection; the socket's addresses are set right after.
    const onAccept = (message: unknown) => {
      const { socket } = message as { socket: Socket & { server?: Server } };
      setImmediate(() => {
        if (socket.localPort !== port || socket.remotePort === undefined) return;
        const listening = socket.server?.address();
        accepted.set(socket.remotePort, {
          from: unmapped(socket.remoteAddress),
          listen: typeof listening === "object" && listening !== null ? listening.address : undefined,
        });
        check();
      });
    };
    subscribe("net.server.socket", onAccept);
    const timer = setTimeout(() => finish(undefined), PROBE_MS);
    client.on("connect", check);
    client.on("error", () => finish(undefined));
  });
}

/** Listens on address:port and pipes every connection to target:port. Resolves with the listen error code, if any. */
function forward(address: string, target: string, port: number): Promise<string | undefined> {
  const server = createServer((socket) => {
    const upstream = connect({ host: target, port });
    socket.pipe(upstream).pipe(socket);
    socket.on("error", () => upstream.destroy());
    upstream.on("error", () => socket.destroy());
    socket.on("close", () => upstream.destroy());
    upstream.on("close", () => socket.destroy());
  });
  return new Promise((resolve) => {
    server.once("error", (error: NodeJS.ErrnoException) => resolve(error.code ?? error.message));
    server.listen({ host: address, port, exclusive: true }, () => {
      server.unref();
      resolve(undefined);
    });
  });
}

const outsideMessage = (where: string) =>
  `next dev listens beyond this machine (${where}): with auth, rate limiting and the production checks are off, so ` +
  "anyone who reaches it could use sign-in and sign-up. Run `dev` as generated (next dev -H localhost); to try the " +
  "app from another device, use a production build (next build, then next start).";

/**
 * Under next dev on `port`: why dev must stop (Next reachable beyond loopback, or another process on the loopback
 * address Next isn't on). Otherwise holds that address, forwarding it to Next, and returns undefined.
 */
export async function devLoopbackProblem(port: number): Promise<string | undefined> {
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    return `next dev: PORT is ${port}, not a port: can't check that the dev server stays on this machine.`;
  }
  const listens = await Promise.all(LOOPBACKS.map((address) => listenAddressHere(address, port)));
  const outside = listens.find((listen) => listen !== undefined && !(LOOPBACKS as readonly string[]).includes(listen));
  if (outside !== undefined) {
    return outsideMessage(outside === "::" || outside === "0.0.0.0" ? "every interface" : outside);
  }
  const target = LOOPBACKS.find((_, index) => listens[index] !== undefined);
  // Neither loopback address leads here: Next listens on a network address only (-H 192.168.…).
  if (target === undefined) return outsideMessage("not on localhost");
  for (const [index, address] of LOOPBACKS.entries()) {
    if (listens[index] !== undefined) continue;
    const code = await forward(address, target, port);
    // No IPv6 loopback on this machine (EADDRNOTAVAIL, EAFNOSUPPORT): nobody can take it either.
    if (code === "EADDRINUSE") {
      const shown = address.includes(":") ? `[${address}]` : address;
      return (
        `next dev: another process is listening on ${shown}:${port}, where localhost can lead too: OAuth callbacks ` +
        "and verification links could reach it. Stop it, or start dev on another port (--port)."
      );
    }
  }
  return undefined;
}
