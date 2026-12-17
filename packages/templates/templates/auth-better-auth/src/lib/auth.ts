// forge:slot auth-db-imports-first
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
// forge:slot auth-db-imports
import { socialProviders } from "./oauth";

const list = (value: string | undefined) => {
  const items = (value ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  return items.length > 0 ? items : undefined;
};

// BETTER_AUTH_SECRET and BETTER_AUTH_URL are read from the environment (.env locally).
function createAuth() {
  if (process.env.NODE_ENV === "production" && !process.env.BETTER_AUTH_URL) {
    throw new Error("BETTER_AUTH_URL is not set: use the app's public URL (https://...) in production.");
  }
  return betterAuth({
    // Development: the port `next dev` is serving on (Next sets PORT, also when 3000 was taken and it picked another),
    // so `dev --port 3101` signs in while .env still says :3000. Only that port: a page on another localhost port
    // (another app, a mail catcher) must not be able to sign you in or out.
    // In production only BETTER_AUTH_URL's origin is: Next inlines NODE_ENV at build time, so built code always reads
    // "production", whatever the environment says when `next start`, server.js or the Docker image runs it.
    trustedOrigins:
      process.env.NODE_ENV === "production" || !process.env.PORT ? [] : [`http://localhost:${process.env.PORT}`],
    // forge:slot auth-database
    emailAndPassword: { enabled: true },
    // GitHub/Google, each only when its client ID and secret are set (src/lib/oauth.ts).
    socialProviders: socialProviders(),
    // Email sign-ups aren't verified, so a GitHub/Google sign-in with the same email must never be linked to them
    // automatically: whoever registered that email with a password would get the account. Better Auth's default, pinned.
    account: { accountLinking: { requireLocalEmailVerified: true } },
    // Counters in the database (rate_limit table), not in memory: limits survive restarts and hold across instances.
    rateLimit: { storage: "database" },
    advanced: {
      // Rate limiting keys on the client IP. Which header holds it depends on where the app runs:
      // see "Deploying" in the README before going live behind a proxy or CDN.
      ipAddress: {
        ipAddressHeaders: list(process.env.AUTH_IP_HEADER),
        trustedProxies: list(process.env.TRUSTED_PROXIES),
      },
    },
    // Keep last: lets Server Actions set the session cookie.
    plugins: [nextCookies()],
  });
}

export type Auth = ReturnType<typeof createAuth>;

let instance: Auth | undefined;

/**
 * The Better Auth instance, created on first use. `next build` and `docker build` import this
 * module without secrets; creating it lazily keeps Better Auth's production secret check
 * (it refuses to run without BETTER_AUTH_SECRET) at request time, where it belongs.
 */
export function getAuth(): Auth {
  instance ??= createAuth();
  return instance;
}
