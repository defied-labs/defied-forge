import { connection } from "next/server";
import { getApiHealth } from "@/lib/api";

/** Server Component: asks the API server (apps/api) for its health on each request. */
export async function ApiStatus() {
  // Per request, never at build time: the API isn't running during `next build`.
  await connection();
  const health = await getApiHealth();
  const label = health === null ? "unreachable" : health.ok ? "up" : "down";
  return (
    <p className="text-prism-sm text-prism-muted-fg">
      API <strong data-api-status={label}>{label}</strong>
      {health?.database ? ` · database ${health.database}` : null}
    </p>
  );
}
