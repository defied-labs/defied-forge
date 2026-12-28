import { request as httpRequest } from "node:http";

/** GET over node:http (fetch can't set Host), to localhost: the status code. */
export function rawGet(port: number, path: string, headers: Record<string, string>): Promise<number> {
  return new Promise((resolve, reject) => {
    const request = httpRequest({ host: "localhost", port, path, headers }, (response) => {
      response.resume();
      resolve(response.statusCode ?? 0);
    });
    request.on("error", reject);
    request.end();
  });
}

/**
 * `exec` blocks the event loop. Past the server's 5 s keep-alive, fetch's idle connection is closed but Node hasn't seen
 * it: on Windows the next fetch reuses it and fails with ECONNRESET. A timer lets the loop read the sockets first; one
 * setImmediate doesn't: it runs before that, and fails as often as nothing at all.
 */
export const dropClosedConnections = () => new Promise<void>((resolve) => setTimeout(resolve, 20));

export async function authPost(
  base: string,
  path: string,
  body: Record<string, unknown>,
  headers: Record<string, string> = {},
) {
  await dropClosedConnections(); // A test may have queried the database just before.
  return fetch(`${base}/api/auth/${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: base, ...headers },
    body: JSON.stringify(body),
  });
}

export function sessionCookie(response: Response): string {
  return response.headers
    .getSetCookie()
    .map((header) => header.split(";")[0] ?? "")
    .join("; ");
}

export async function waitForPage(url: string, timeoutMs: number): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  let last: unknown;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url);
      if (response.ok) return await response.text();
      last = new Error(`HTTP ${response.status}`);
    } catch (error) {
      last = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`${url} did not respond: ${String(last)}`);
}
