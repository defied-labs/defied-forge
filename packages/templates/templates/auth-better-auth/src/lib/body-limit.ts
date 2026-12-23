/** Largest request body Better Auth is given, in bytes: its own requests are well under 2 KB. */
export const AUTH_MAX_BODY = 16 * 1024;

const tooLarge = () => Response.json({ message: "The request is too large." }, { status: 413 });

/**
 * The request with its body read under `max` bytes, or a 413 response. Better Auth logs a refused callbackURL in
 * full and stores parts of what it is sent before its hooks run, and Next sets no limit on route handlers. A body
 * sent in chunks (no Content-Length) is counted as it arrives and dropped as soon as it passes the limit.
 */
export async function withBodyLimit(request: Request, max: number): Promise<Request | Response> {
  if (!request.body) return request;
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > max) return tooLarge();
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (let read = await reader.read(); !read.done; read = await reader.read()) {
    size += read.value.byteLength;
    if (size > max) {
      await reader.cancel();
      return tooLarge();
    }
    chunks.push(read.value);
  }
  const body = new Uint8Array(size);
  chunks.reduce((offset, chunk) => {
    body.set(chunk, offset);
    return offset + chunk.byteLength;
  }, 0);
  const headers = new Headers(request.headers);
  headers.delete("transfer-encoding");
  headers.set("content-length", String(size));
  return new Request(request.url, { method: request.method, headers, body });
}
