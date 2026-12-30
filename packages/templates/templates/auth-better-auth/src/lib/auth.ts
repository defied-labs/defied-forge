// forge:slot auth-db-imports-first
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { after } from "next/server";
// forge:slot auth-db-imports
import { assertAuthEnv, devBaseURL, list, mayWriteLinks } from "./auth-env";
import { cappedProfile, cappedSession, oauthStartProblem, profileProblem, withoutIdToken } from "./auth-hooks";
import { onlyAuthEndpoints } from "./auth-rate-limit";
import { type CapAdapter, type EmailKind, emailCaps, sendQueue } from "./email/email-limits";
import { passwordResetEmail, resetLink } from "./email/password-reset-email";
import { type Email, sendEmail } from "./email/send-email";
import { verificationEmail } from "./email/verification-email";
import { socialProviders, unverifiedProfile } from "./oauth";
import { dropExpiredAccount, sweepExpiredAccounts } from "./unverified-accounts";
import { VERIFICATION_HEADER, verificationLink } from "./verification-link";
import { linkClaims, verifyOnSignIn } from "./verify-on-sign-in";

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
// Sign-up and profile updates: name and image URL (text only) and email. Starting an OAuth flow, stored for 10 minutes: no
// additionalData, a small body.
function requestLimits(path: string, body: unknown) {
  const problem = profileProblem(path, body) ?? oauthStartProblem(path, body);
  if (problem) throw new APIError("UNPROCESSABLE_ENTITY", { message: problem });
}

// The requests that look an account up by its email: one nobody verified in 24 hours is deleted first
// (src/lib/unverified-accounts.ts). GitHub and Google sign-ins do it once they know the email (socialProviders below).
const EMAIL_PATHS = new Set([
  "/sign-up/email",
  "/sign-in/email",
  "/send-verification-email",
  "/request-password-reset",
]);

const beforeRequest = createAuthMiddleware(async (ctx) => {
  requestLimits(ctx.path, ctx.body);
  if (!EMAIL_PATHS.has(ctx.path)) return;
  // From an emailed link: with the right password too, the email is verified and the sign-in goes on.
  const token = ctx.path === "/sign-in/email" ? ctx.headers?.get(VERIFICATION_HEADER) : undefined;
  if (token) await verifyOnSignIn(ctx.context, token, ctx.body);
  await dropExpiredAccount(ctx.body?.email);
  if (ctx.path === "/sign-up/email") after(sweepExpiredAccounts);
});

// Emails: a few at a time, the rest wait (or are dropped past 100): src/lib/email/email-limits.ts.
const emailQueue = sendQueue({ concurrency: 5, maxPending: 100 });

/**
 * Sends it unless the per-address or total limit is reached, or its link would be printed to a deployed app's log
 * (src/lib/auth-env.ts). Runs after the response; logs, never throws.
 */
async function mail(kind: EmailKind, email: Email) {
  if (!mayWriteLinks()) {
    console.error("Email not sent: set RESEND_API_KEY and EMAIL_FROM (README, Email).");
    return;
  }
  try {
    // The counters live in Better Auth's rate_limit table (its adapter: Postgres or SQLite alike).
    const { adapter } = await getAuth().$context;
    if (!(await emailCaps(adapter as unknown as CapAdapter).allow(kind, email.to))) {
      console.warn("Email not sent: the limit for this address or for all addresses was reached.");
      return;
    }
    await emailQueue(() => sendEmail(email));
  } catch (error) {
    console.error(`Email not sent: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/**
 * Whoever used a reset link reads that mailbox: the address is verified. This is also how an owner takes back an account
 * someone else registered with their address: the reset replaced that password and ended its sessions.
 */
async function markVerified(userId: string) {
  try {
    await (await getAuth().$context).internalAdapter.updateUser(userId, { emailVerified: true });
  } catch (error) {
    // The password is already changed: the next sign-in offers a verification link instead.
    console.error(`Email not marked verified: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/** Better Auth spends only the reset link that was used: the user's other ones, up to an hour old, stop working too. */
async function dropResetLinks(userId: string) {
  try {
    const { adapter } = await getAuth().$context;
    // A reset link's row holds the user's id as its value (its identifier is hashed).
    await adapter.deleteMany({ model: "verification", where: [{ field: "value", value: userId }] });
  } catch (error) {
    console.error(`Older reset links not deleted: ${error instanceof Error ? error.message : String(error)}`);
  }
}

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
    // An email/password account signs in only once its email is verified. Better Auth then answers a sign-up for an
    // existing email exactly like a new one, so sign-up doesn't tell who has an account.
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
      // Sent after the response, like the verification link below: the answer is the same for an unknown address.
      sendResetPassword: async ({ user, url }) => {
        after(() => mail("password-reset", passwordResetEmail(user.email, resetLink(url))));
      },
      // Whoever knew the old password is signed out everywhere.
      revokeSessionsOnPasswordReset: true,
      onPasswordReset: async ({ user }) => {
        await Promise.all([markVerified(user.id), dropResetLinks(user.id)]);
      },
    },
    // Reset tokens hashed: a database dump doesn't hand out working links.
    verification: { storeIdentifier: { default: "plain", overrides: { "reset-password": "hashed" } } },
    emailVerification: {
      // Sent after the response (after()): the sign-up and resend answers never wait on, and can't be timed against,
      // the limits or the mail provider, and a skipped email answers like a sent one.
      // The link opens the sign-in page: it verifies only together with the password (src/lib/verify-on-sign-in.ts).
      sendVerificationEmail: async ({ user, url, token }) => {
        after(() => mail("verification", verificationEmail(user.email, verificationLink(url, token))));
      },
      // An unverified sign-in only answers 403: new links come from the resend button (limited below).
      sendOnSignIn: false,
    },
    // Better Auth's own endpoint for the link verifies with the token alone: off, or whoever registered your address
    // with their password would get a verified account as soon as you open the link. (Its changeEmail option uses the
    // same endpoint: turning that on needs another answer to this.)
    disabledPaths: ["/verify-email"],
    // GitHub/Google, each only when its client ID and secret are set (src/lib/oauth.ts).
    socialProviders: socialProviders(dropExpiredAccount),
    // A new GitHub/Google account only with an email the provider verified (src/lib/oauth.ts).
    user: { validateUserInfo: unverifiedProfile },
    // A GitHub/Google sign-in is linked to an email/password account only once that account's email is verified:
    // otherwise whoever registered someone else's email with a password would get their account. Better Auth's
    // default, pinned.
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
      // The first matching rule applies. These three mail whoever owns the address, so per client and 10 minutes at most
      // 3 new links of each kind (Better Auth's own default: 3 per minute) and 5 sign-ups (its default, 3 per 10 seconds,
      // is 180). People behind one IP share them: raise the sign-ups for an office or a classroom.
      customRules: {
        "/sign-up/email": { window: 600, max: 5 },
        "/send-verification-email": { window: 600, max: 3 },
        "/request-password-reset": { window: 600, max: 3 },
        "/**": countAuthEndpoints,
      },
    },
    advanced: {
      // Origin/CSRF checks and the callbackURL allow-list always on: Better Auth's own default turns them off when TEST
      // is set or NODE_ENV is "test" at runtime, which `next start`, server.js and `next dev` accept.
      disableOriginCheck: false,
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
    hooks: { before: beforeRequest },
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

/**
 * The token of a verification link (/sign-in?verify=...) while it works, or undefined: for the sign-in page. It stops
 * working after an hour, and when its account is deleted (src/lib/unverified-accounts.ts).
 */
export async function workingLinkToken(token: unknown): Promise<string | undefined> {
  if (typeof token !== "string") return undefined;
  const { secret, internalAdapter } = await getAuth().$context;
  const claims = await linkClaims(token, secret);
  return claims && (await internalAdapter.findUserById(claims.userId)) ? token : undefined;
}
