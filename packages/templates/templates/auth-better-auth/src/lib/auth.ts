// forge:slot auth-db-imports-first
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
// forge:slot auth-db-imports
import { assertAuthEnv, devBaseURL, list } from "./auth-env";
import { cappedProfile, cappedSession, oauthStartProblem, profileProblem, withoutIdToken } from "./auth-hooks";
import { onlyAuthEndpoints } from "./auth-rate-limit";
import { socialProviders } from "./oauth";

// Where src/app/api/auth/[...all]/route.ts serves Better Auth (its default, pinned: the rate-limit rule reads it).
const BASE_PATH = "/api/auth";

// The instance's endpoints for the rate-limit rule, set once it exists. Typed on its own: reading getAuth() inside the
// options would make the instance's type depend on itself.
let endpoints: Readonly<Record<string, { path?: string }>> = {};
// Likewise the OAuth provider ids it has (GitHub/Google when configured, plus any a plugin adds).
let providerIds: () => Promise<string[]> = async () => [];
// Only Better Auth's own endpoints are counted (src/lib/auth-rate-limit.ts).
const countAuthEndpoints = onlyAuthEndpoints(() => endpoints, { basePath: BASE_PATH, providers: () => providerIds() });

// Better Auth stores what these requests send (auth-hooks.ts): refused above the limits (422), before any write.
// Sign-up and profile updates: name, image URL and email. Starting an OAuth flow, stored for 10 minutes: no
// additionalData, a small body.
const requestLimits = createAuthMiddleware(async (ctx) => {
  const problem = profileProblem(ctx.path, ctx.body) ?? oauthStartProblem(ctx.path, ctx.body);
  if (problem) throw new APIError("UNPROCESSABLE_ENTITY", { message: problem });
});

// BETTER_AUTH_SECRET, BETTER_AUTH_URL and the client IP source are read from the environment (.env locally).
function createAuth() {
  // Production settings are checked when the server starts (src/instrumentation.ts); again here, in case it runs
  // without instrumentation.
  assertAuthEnv();
  const auth = betterAuth({
    // Development: BETTER_AUTH_URL on the dev server's port, so OAuth callbacks come back to it (`dev --port 3101`).
    // Production builds: undefined, Better Auth reads BETTER_AUTH_URL.
    baseURL: devBaseURL(),
    basePath: BASE_PATH,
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
    // OAuth access and refresh tokens encrypted with BETTER_AUTH_SECRET: a database dump doesn't hand them out.
    account: { accountLinking: { requireLocalEmailVerified: true }, encryptOAuthTokens: true },
    // OAuth profiles are written without the 422 checks below: capped on every write instead. The provider's ID
    // token is never stored (Better Auth doesn't encrypt it, and nothing here reads it). src/lib/auth-hooks.ts.
    databaseHooks: {
      // Every sign-in stores the User-Agent header, and expired sessions are never deleted: cut to 512 characters.
      session: { create: { before: async (session) => cappedSession(session) } },
      user: {
        create: { before: async (user) => cappedProfile(user) },
        update: { before: async (user) => cappedProfile(user) },
      },
      account: {
        create: { before: async (account) => withoutIdToken(account) },
        update: { before: async (account) => withoutIdToken(account) },
      },
    },
    // Counters in the database (rate_limit table), not in memory: limits survive restarts and hold across instances.
    // On in every production build: Better Auth's own default reads NODE_ENV at runtime, so NODE_ENV=staging on
    // `next start` would turn it off while the checks above (build-time NODE_ENV) still pass.
    // Only Better Auth's own endpoints are counted: a request to any other /api/auth path, a reset link's token or the
    // callback of a provider that is off writes no row (auth-rate-limit.ts).
    rateLimit: {
      enabled: process.env.NODE_ENV === "production",
      storage: "database",
      customRules: { "/**": countAuthEndpoints },
    },
    advanced: {
      // Origin/CSRF checks and the callbackURL allow-list on in every production build: Better Auth's own default
      // turns them off when TEST is set or NODE_ENV is "test" at runtime, which `next start` and server.js accept.
      disableOriginCheck: process.env.NODE_ENV === "production" ? false : undefined,
      // Rate limiting keys on the client IP. Which header holds it depends on what is in front of the app:
      // see "Deploying" in the README (src/lib/auth-env.ts checks both values in production).
      ipAddress: {
        ipAddressHeaders: list(process.env.AUTH_IP_HEADER),
        trustedProxies: list(process.env.TRUSTED_PROXIES),
        // One limit per IPv6 /48 (Better Auth's default is /64): a single customer often gets a whole /48, which
        // would be 65,536 separate limits. Users in the same /48 (one company, one ISP site) share it.
        ipv6Subnet: 48,
      },
    },
    hooks: { before: requestLimits },
    // Keep last: lets Server Actions set the session cookie.
    plugins: [nextCookies()],
  });
  endpoints = auth.api;
  providerIds = async () => (await auth.$context).socialProviders.map((provider) => provider.id);
  return auth;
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
