import { mkdtempSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { type Client, createClient, type InValue } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import { vi } from "vitest";
import { settled } from "./next-server.ts";
import { HARNESS_ROOT } from "./setup.ts";

const ORIGIN = "http://localhost:3000";
/** What signs the links' tokens. */
export const SECRET = "harness-secret-0123456789-abcdefghij";

/** What the tests use of the generated src/lib/auth.ts (written at run time: no types to import). */
type AuthModule = {
  getAuth: () => { handler: (request: Request) => Promise<Response> };
  workingLinkToken: (token: unknown) => Promise<string | undefined>;
};

/**
 * The generated project's Better Auth on a real SQLite file, called through its HTTP handler as Next's route does.
 * Emails land in `mails`: without RESEND_API_KEY they go to the log. Rate limiting is off (it follows NODE_ENV).
 */
export async function startAuthApp(env: Readonly<Record<string, string>> = {}) {
  const folder = mkdtempSync(join(tmpdir(), "forge-auth-"));
  const url = pathToFileURL(join(folder, "test.db")).href;
  const client: Client = createClient({ url });
  await migrate(drizzle({ client }), { migrationsFolder: join(HARNESS_ROOT, "drizzle") });

  const settings = {
    DATABASE_URL: url,
    BETTER_AUTH_URL: ORIGIN,
    BETTER_AUTH_SECRET: SECRET,
    AUTH_IP_HEADER: "x-forwarded-for",
    PORT: undefined,
    RESEND_API_KEY: undefined,
    ...env,
  };
  for (const [name, value] of Object.entries(settings)) vi.stubEnv(name, value);
  const mails: string[] = [];
  const info = vi.spyOn(console, "info").mockImplementation((line) => void mails.push(String(line)));

  // A new instance per app: auth.ts keeps its own in a module variable, src/db one per process.
  vi.resetModules();
  Reflect.deleteProperty(globalThis, "forgeDb");
  const authModule = "@/lib/auth";
  const { getAuth, workingLinkToken } = (await import(authModule)) as AuthModule;

  const request = async (path: string, init: RequestInit = {}) => {
    const headers = new Headers({ origin: ORIGIN, "x-forwarded-for": "198.18.0.1" });
    for (const [name, value] of new Headers(init.headers)) headers.set(name, value);
    const response = await getAuth().handler(new Request(new URL(path, ORIGIN), { ...init, headers }));
    await (await import("next/server" as string)).settled();
    return response;
  };

  return {
    mails,
    /** What the sign-in page asks about its ?verify= token. */
    workingLinkToken,
    /** POSTs JSON to /api/auth/<path>; resolves once the work left for after the response is done too. */
    post: (path: string, body: object, headers: Record<string, string> = {}) =>
      request(`/api/auth/${path}`, {
        method: "POST",
        body: JSON.stringify(body),
        headers: { "content-type": "application/json", ...headers },
      }),
    get: (path: string, headers: Record<string, string> = {}) => request(path, { headers }),
    /** Rows of one SQL statement. */
    sql: async (statement: string, args: InValue[] = []) => (await client.execute({ sql: statement, args })).rows,
    close: async () => {
      await settled();
      info.mockRestore();
      vi.unstubAllEnvs();
      client.close();
      // The app's own connection still holds the file on Windows: the system's temp folder keeps it then.
      await rm(folder, { recursive: true, force: true }).catch(() => undefined);
    },
  };
}

export type AuthApp = Awaited<ReturnType<typeof startAuthApp>>;
