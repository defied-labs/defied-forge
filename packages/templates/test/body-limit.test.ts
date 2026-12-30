import { describe, expect, it } from "vitest";
// The generated app's own module (copied verbatim into every auth project), tested as it ships.
import { AUTH_MAX_BODY, withBodyLimit } from "../templates/auth-better-auth/src/lib/body-limit";

const url = "http://localhost:3000/api/auth/sign-out";

/** A body sent in chunks with no Content-Length, as `Transfer-Encoding: chunked` arrives. */
function chunked(chunks: number, size: number): { request: Request; pulled: () => number } {
  let sent = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (sent === chunks) return controller.close();
      sent += 1;
      controller.enqueue(new Uint8Array(size).fill(97));
    },
  });
  return { request: new Request(url, { method: "POST", body, duplex: "half" } as RequestInit), pulled: () => sent };
}

/**
 * Better Auth logs a refused callbackURL in full and stores parts of request bodies, before any of its hooks run:
 * every auth request body is read with a limit first, and refused (413) above it.
 */
describe("withBodyLimit (generated src/lib/body-limit.ts)", () => {
  it("passes a small JSON body through unchanged, headers included", async () => {
    const body = JSON.stringify({ email: "a@example.com", password: "correct horse battery staple" });
    const request = new Request(url, {
      method: "POST",
      body,
      headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.7" },
    });
    const limited = await withBodyLimit(request, AUTH_MAX_BODY);
    expect(limited).toBeInstanceOf(Request);
    const passed = limited as Request;
    expect(await passed.text()).toBe(body);
    expect(passed.headers.get("x-forwarded-for")).toBe("203.0.113.7");
    expect(passed.url).toBe(url);
    expect(passed.method).toBe("POST");
  });

  it("refuses a body whose Content-Length is over the limit without reading it", async () => {
    const request = new Request(url, { method: "POST", body: "x".repeat(AUTH_MAX_BODY + 1) });
    const limited = await withBodyLimit(request, AUTH_MAX_BODY);
    expect((limited as Response).status).toBe(413);
  });

  it("refuses a chunked body (no Content-Length) once it passes the limit, without reading the rest", async () => {
    const { request, pulled } = chunked(1000, 1024); // 1 MB in 1 KB chunks
    const limited = await withBodyLimit(request, AUTH_MAX_BODY);
    expect((limited as Response).status).toBe(413);
    // 17 chunks pass the 16 KB limit; the stream may have queued one more ahead.
    expect(pulled()).toBeLessThan(20);
  });

  it("accepts a chunked body under the limit", async () => {
    const limited = await withBodyLimit(chunked(4, 1024).request, AUTH_MAX_BODY);
    expect(await (limited as Request).text()).toBe("a".repeat(4096));
  });

  it("passes a request without a body through", async () => {
    const request = new Request(url, { method: "POST" });
    expect(await withBodyLimit(request, AUTH_MAX_BODY)).toBe(request);
  });
});

describe("the body limit, at its edge", () => {
  it("accepts a body of exactly the limit", async () => {
    const request = new Request(url, { method: "POST", body: "x".repeat(AUTH_MAX_BODY) });
    expect(await withBodyLimit(request, AUTH_MAX_BODY)).toBeInstanceOf(Request);
  });

  it("refuses a declared length over the limit without reading the body", async () => {
    const headers = { "content-length": String(AUTH_MAX_BODY + 1) };
    const request = new Request(url, { method: "POST", body: "x", headers });
    expect(((await withBodyLimit(request, AUTH_MAX_BODY)) as Response).status).toBe(413);
    expect(request.bodyUsed).toBe(false);
  });
});
