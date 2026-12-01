// Route handlers are the API: one route.ts per endpoint under src/app/api.
export function GET() {
  return Response.json({ ok: true });
}
