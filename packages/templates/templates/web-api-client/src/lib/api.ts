/** Shape of GET /health on the API server (apps/api). */
export type ApiHealth = { ok: boolean; database?: "up" | "down" };

/**
 * Calls the API server from the web app's server code. API_URL comes from the repository's .env locally and
 * from compose inside Docker (where the API is reachable as http://api:4000). Returns null when unreachable.
 */
export async function getApiHealth(): Promise<ApiHealth | null> {
  const base = process.env.API_URL;
  if (!base) return null;
  try {
    const response = await fetch(new URL("/health", base), { cache: "no-store", signal: AbortSignal.timeout(3000) });
    return (await response.json()) as ApiHealth;
  } catch {
    return null;
  }
}
