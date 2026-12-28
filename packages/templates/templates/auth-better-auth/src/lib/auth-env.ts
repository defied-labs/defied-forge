import { findInvalidTrustedProxies, normalizeIP } from "@better-auth/core/utils/ip";
import { emailEnvProblems, sendsEmail } from "./email/send-email";

/** A comma-separated variable as a list: undefined when it holds nothing but blanks and commas. */
export const list = (value: string | undefined) => {
  const items = (value ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  return items.length > 0 ? items : undefined;
};

// An HTTP header name (RFC 9110 token).
const HEADER_NAME = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;

// Narrowest prefix a proxy range may have. Wider ranges hold addresses anyone can rent (a cloud VM, a free IPv6
// tunnel): trusted as a proxy, such an address picks its own client IP. Cloudflare publishes 2a06:98c0::/29.
const MIN_PREFIX = { ipv4: 8, ipv6: 29 };

/**
 * An entry whose CIDR range is wider than MIN_PREFIX. IPv4 or IPv6 as Better Auth reads it: normalizeIP turns
 * IPv4-mapped addresses (::ffff:10.0.0.0, ::ffff:a00:0) into IPv4, like its CIDR parser, and leaves other IPv6 alone
 * (2600::1.2.3.4 stays IPv6). Run on entries Better Auth already accepts.
 */
function isTooWide(entry: string): boolean {
  const slash = entry.lastIndexOf("/");
  if (slash === -1) return false;
  const ipv4 = !normalizeIP(entry.slice(0, slash)).includes(":");
  return Number(entry.slice(slash + 1)) < (ipv4 ? MIN_PREFIX.ipv4 : MIN_PREFIX.ipv6);
}

/** Proxy entries Better Auth can't parse (its own parser, so both agree) or whose range is too wide. */
function invalidProxies(proxies: string[]): string[] {
  const unparsable = new Set(findInvalidTrustedProxies(proxies));
  return proxies.filter((proxy) => unparsable.has(proxy) || isTooWide(proxy));
}

function headerProblems(headers: string[]): string[] {
  const problems: string[] = [];
  const badHeaders = headers.filter((header) => !HEADER_NAME.test(header));
  if (badHeaders.length > 0) {
    problems.push(`AUTH_IP_HEADER holds header names only: ${badHeaders.join(", ")} is not one.`);
  }
  if (headers.some((header) => header.toLowerCase() === "forwarded")) {
    problems.push(
      "AUTH_IP_HEADER can't be Forwarded: Better Auth reads one address per header, not its for= format. Use a single-value header (x-real-ip...) or TRUSTED_PROXIES.",
    );
  }
  return problems;
}

// Better Auth's built-in fallback secret: public, so anyone could sign sessions and verification tokens with it.
const BETTER_AUTH_DEFAULT_SECRET = "better-auth-secret-12345678901234567890";
const LOCALHOST = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** Whether BETTER_AUTH_URL is http://localhost (or 127.0.0.1, [::1]): a production run on this machine. */
function isLocalURL(value: string | undefined): boolean {
  const url = value && URL.canParse(value) ? new URL(value) : undefined;
  return url?.protocol === "http:" && LOCALHOST.has(url.hostname);
}

/**
 * Whether verification and reset links may go out: by email, or to the log of a server on your own machine. In the log of
 * a deployed app, anyone who reads the logs could take over any account with a reset, or verify one with an address that
 * isn't theirs.
 */
export function mayWriteLinks(
  env: NodeJS.ProcessEnv = process.env,
  // Written out: Next fixes it at build time, so NODE_ENV=staging on a production build doesn't turn printing on.
  production: boolean = process.env.NODE_ENV === "production",
): boolean {
  return sendsEmail(env) || !production || isLocalURL(env.BETTER_AUTH_URL);
}

/** Whether a URL points at this machine, over http or https (a local TLS proxy). */
function isLocalHost(value: string): boolean {
  return URL.canParse(value) && LOCALHOST.has(new URL(value).hostname);
}

/** BETTER_AUTH_URL problems: unset, not a URL, or plain HTTP (the session cookie loses Secure) outside localhost. */
function urlProblems(value: string | undefined): string[] {
  if (!value) return ["BETTER_AUTH_URL is not set: use the app's public URL (https://...)."];
  const url = URL.canParse(value) ? new URL(value) : undefined;
  if (url?.protocol === "https:" || isLocalURL(value)) return [];
  return [`BETTER_AUTH_URL must be an https:// URL (http:// only for localhost): ${value} is not one.`];
}

// A random base64 or hex secret of 32+ characters has at least 16 distinct ones; "a" * 32 or "password" * 4 don't.
const MIN_DISTINCT = 16;

/** Secret problems. Better Auth prefers BETTER_AUTH_SECRETS when it is set, so that one would bypass these checks. */
function secretProblems(env: NodeJS.ProcessEnv): string[] {
  const secret = env.BETTER_AUTH_SECRET ?? "";
  const problems: string[] = [];
  // Better Auth signs with the string as it is: a space or line break pasted with it is part of the secret.
  if (/\s/.test(secret)) {
    problems.push(
      "BETTER_AUTH_SECRET contains whitespace (a space or line break copied with it?): use the generated value alone, e.g. from openssl rand -base64 32.",
    );
  } else if (secret.length < 32 || secret === BETTER_AUTH_DEFAULT_SECRET) {
    problems.push(
      "BETTER_AUTH_SECRET must be a random value of at least 32 characters: generate one with openssl rand -base64 32.",
    );
  } else if (new Set(secret).size < MIN_DISTINCT) {
    problems.push(
      `BETTER_AUTH_SECRET has fewer than ${MIN_DISTINCT} distinct characters, so it is guessable: generate one with openssl rand -base64 32.`,
    );
  }
  if (env.BETTER_AUTH_SECRETS) {
    problems.push("BETTER_AUTH_SECRETS is not supported here: unset it and use BETTER_AUTH_SECRET.");
  }
  return problems;
}

/**
 * Better Auth trusts every origin in BETTER_AUTH_TRUSTED_ORIGINS for callbackURL and CSRF checks: one variable away
 * from letting another site (or http://localhost) post to the app. Extra origins go in auth.ts, where they're reviewed.
 */
function originProblems(env: NodeJS.ProcessEnv): string[] {
  if (!env.BETTER_AUTH_TRUSTED_ORIGINS?.trim()) return [];
  return [
    "BETTER_AUTH_TRUSTED_ORIGINS is not supported here: unset it and list extra origins in trustedOrigins (src/lib/auth.ts).",
  ];
}

/**
 * What stops auth from running in production; empty when nothing does. Rate limiting keys on the client IP, and
 * Better Auth falls back to a single x-forwarded-for value, which any client can send when no proxy sets it, when the
 * settings are missing or unusable (blank lists, entries that aren't addresses). So each must be set and valid. The
 * secret too: Better Auth refuses its public default only when NODE_ENV says production at runtime.
 */
export function authEnvProblems(env: NodeJS.ProcessEnv = process.env): string[] {
  const problems = [
    ...urlProblems(env.BETTER_AUTH_URL),
    ...secretProblems(env),
    ...originProblems(env),
    ...emailEnvProblems(env),
  ];
  const headers = list(env.AUTH_IP_HEADER) ?? [];
  const proxies = list(env.TRUSTED_PROXIES) ?? [];
  problems.push(...headerProblems(headers));
  const badProxies = invalidProxies(proxies);
  if (badProxies.length > 0) {
    problems.push(
      `TRUSTED_PROXIES accepts IPs and CIDR ranges of at least /${MIN_PREFIX.ipv4} (IPv4) or /${MIN_PREFIX.ipv6} (IPv6): ${badProxies.join(", ")} is not one.`,
    );
  }
  // Without TRUSTED_PROXIES Better Auth takes x-forwarded-for as sent, and proxies append to it (nginx's default):
  // any client picks a new IP per request. Fine only for a production run on this machine (the CLI's .env, compose).
  const forwardedFor = headers.some((header) => header.toLowerCase() === "x-forwarded-for");
  if (forwardedFor && proxies.length === 0 && !isLocalURL(env.BETTER_AUTH_URL)) {
    problems.push(
      "AUTH_IP_HEADER=x-forwarded-for needs TRUSTED_PROXIES on a server: without it any client can send a new x-forwarded-for on every request and is never rate limited. Set TRUSTED_PROXIES to your proxies' addresses, or AUTH_IP_HEADER to a header your proxy sets to one address (x-real-ip, cf-connecting-ip) (README, Deploying).",
    );
  }
  if (headers.length === 0 && proxies.length === 0) {
    problems.push(
      "AUTH_IP_HEADER or TRUSTED_PROXIES must say where the client IP comes from, or sign-in rate limiting can be bypassed (README, Deploying).",
    );
  }
  return problems;
}

/**
 * A development build served outside `next dev` (`next build --debug-prerender`, or experimental.allowDevelopmentBuild):
 * its code reads NODE_ENV "development", so rate limiting, origin checks and the checks below are off. All three values
 * are inlined at build time: Next defines __NEXT_DEV_SERVER as "1" only for `next dev`, "" in every build, and
 * NEXT_RUNTIME ("nodejs" or "edge") in every server bundle. Without NEXT_RUNTIME this is code running outside Next (a
 * tsx script, your own tests with NODE_ENV=development), not a build. The build test catches a dropped __NEXT_DEV_SERVER,
 * not a dropped NEXT_RUNTIME: it serves with `next start`, which also sets NEXT_RUNTIME at runtime (standalone doesn't).
 * A page that calls getAuth() while being prerendered would make `next build --debug-prerender` fail with this check's
 * message instead of the real prerender error. Every auth page is dynamic today, so it can't happen.
 */
export function isDevelopmentBuild(): boolean {
  return process.env.NODE_ENV === "development" && !process.env.__NEXT_DEV_SERVER && !!process.env.NEXT_RUNTIME;
}

/**
 * Debugging a development build on this machine: ALLOW_DEVELOPMENT_BUILD=1 counts only with BETTER_AUTH_URL on
 * http://localhost, so a value left in a .env (which compose, docker --env-file and .next/standalone all carry) can't
 * open a development build on a server, where BETTER_AUTH_URL is the public https URL.
 */
function developmentBuildAllowed(env: NodeJS.ProcessEnv): boolean {
  return env.ALLOW_DEVELOPMENT_BUILD === "1" && isLocalURL(env.BETTER_AUTH_URL);
}

/**
 * Throws in production when auth can't run safely, and for a development build unless it is being debugged locally
 * (developmentBuildAllowed). NODE_ENV is inlined at build time: built code always reads "production", `next dev`
 * reads "development", whatever the environment says when the server starts.
 */
export function assertAuthEnv(env: NodeJS.ProcessEnv = process.env): void {
  // `next dev` has rate limiting, origin checks and the checks below off: on a public URL it is an unguarded server.
  // Every variable Better Auth takes its base URL from counts, not only BETTER_AUTH_URL.
  const baseURL = configuredBaseURL(env);
  if (process.env.__NEXT_DEV_SERVER === "1" && baseURL && !isLocalHost(baseURL)) {
    throw new Error(
      `next dev serves ${baseURL} (Better Auth's base URL) with rate limiting and the production auth checks off. Use http://localhost under next dev; deploy with next build and next start.`,
    );
  }
  if (process.env.__NEXT_DEV_SERVER === "1" && env.BETTER_AUTH_TRUSTED_ORIGINS?.trim()) {
    // Better Auth trusts these in every mode: under next dev they'd let a tunnel's page sign in.
    throw new Error(`next dev: ${originProblems(env).join(" ")}`);
  }
  if (isDevelopmentBuild()) {
    if (developmentBuildAllowed(env)) return;
    throw new Error(
      "This is a development build (next build --debug-prerender, or experimental.allowDevelopmentBuild) and it is not running under next dev: rate limiting, origin checks and the production auth checks are off. Deploy a plain `next build`. To debug this build on your machine, start it with ALLOW_DEVELOPMENT_BUILD=1 on the command line (never in .env) and BETTER_AUTH_URL on http://localhost.",
    );
  }
  if (process.env.NODE_ENV !== "production") return;
  const problems = authEnvProblems(env);
  if (problems.length > 0) throw new Error(`Auth can't run in production:\n- ${problems.join("\n- ")}`);
}

/** 127.0.0.0/8, ::1 and their IPv4-mapped form: a connection from this machine. */
function isLoopback(address: string): boolean {
  const ip = address.trim().replace(/^::ffff:/i, "");
  return ip === "::1" || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(ip);
}

// Client-IP headers that only a proxy, CDN or tunnel sets (Next fills x-forwarded-* itself, so those are read by value).
const PROXY_HEADERS = ["forwarded", "x-real-ip", "cf-connecting-ip", "true-client-ip", "fly-client-ip"];

/**
 * Under next dev (rate limiting and the production checks off), why an auth request must not be served: it came through
 * an HTTP proxy or tunnel (cloudflared, ngrok http, VS Code port forwarding), which keeps BETTER_AUTH_URL on localhost,
 * so assertAuthEnv can't see it; the request can. Next sets x-forwarded-host to the Host and x-forwarded-for to the
 * socket's address when they are missing, and keeps a client's own: these headers only catch proxies that add them.
 * The network itself is kept out by the socket: instrumentation stops next dev unless it listens on loopback only
 * (lib/dev-loopback). A raw TCP tunnel (ssh -R, ngrok tcp) arrives on loopback and can't be told apart: never point one
 * at the dev server.
 */
export function devRequestProblem(request: Request): string | undefined {
  if (process.env.__NEXT_DEV_SERVER !== "1") return undefined;
  const { headers } = request;
  const hosts = [headers.get("host") ?? "", headers.get("x-forwarded-host") ?? headers.get("host") ?? ""];
  const forwardedFor = (headers.get("x-forwarded-for") ?? "").split(",").filter((hop) => hop.trim() !== "");
  // Next always fills in at least the socket's address: none means a client sent an empty header to hide it.
  const local =
    hosts.every((host) => isLocalHost(`http://${host}`)) &&
    forwardedFor.length > 0 &&
    forwardedFor.every(isLoopback) &&
    !PROXY_HEADERS.some((name) => headers.has(name));
  if (local) return undefined;
  return "next dev serves auth only to a browser on this machine (rate limiting and the production checks are off): this request came through the network, a proxy or a tunnel. Use next build and next start to serve others.";
}

// What the CLI writes in .env. Only these follow the dev server's port: a value someone changed (another port for
// port forwarding or docker -p, https://localhost behind a TLS proxy) says where the browser reaches the app.
const DEFAULT_LOCAL_URLS = new Set(["http://localhost:3000/", "http://127.0.0.1:3000/"]);

/** The base URL Better Auth (1.7) reads from the environment, in its order; empty when none is set. */
function configuredBaseURL(env: NodeJS.ProcessEnv): string {
  const baseURL = env.BASE_URL !== "/" ? env.BASE_URL : undefined;
  return (
    env.BETTER_AUTH_URL ||
    env.NEXT_PUBLIC_BETTER_AUTH_URL ||
    env.PUBLIC_BETTER_AUTH_URL ||
    env.NUXT_PUBLIC_BETTER_AUTH_URL ||
    env.NUXT_PUBLIC_AUTH_URL ||
    baseURL ||
    ""
  );
}

/**
 * Better Auth's base URL in development: the dev server's port (Next sets PORT, also when 3000 was taken) when
 * BETTER_AUTH_URL is unset or still what the CLI wrote, so GitHub/Google send you back to the server you are using.
 * undefined: Better Auth reads BETTER_AUTH_URL itself, as it always does in production builds (NODE_ENV is inlined at
 * build time).
 */
export function devBaseURL(env: NodeJS.ProcessEnv = process.env): string | undefined {
  if (process.env.NODE_ENV === "production" || !env.PORT) return undefined;
  const configured = configuredBaseURL(env);
  if (!configured) return `http://localhost:${env.PORT}`;
  if (!URL.canParse(configured)) return undefined;
  const url = new URL(configured);
  return DEFAULT_LOCAL_URLS.has(url.href) ? `http://${url.hostname}:${env.PORT}` : undefined;
}

/** The OAuth callback URLs to allow when the dev server isn't on BETTER_AUTH_URL's port; undefined when it is. */
export function devOAuthNotice(providers: readonly string[], env: NodeJS.ProcessEnv = process.env): string | undefined {
  const base = devBaseURL(env);
  // Only ever the CLI's default or nothing (devBaseURL leaves any other value alone): no credentials to print.
  const configured = configuredBaseURL(env);
  if (!base || providers.length === 0 || (configured && new URL(configured).href === `${base}/`)) return undefined;
  return [
    `OAuth sign-in comes back to this dev server (${base}), not to BETTER_AUTH_URL (${configured || "not set"}). Allow these callback URLs in each provider's settings:`,
    ...providers.map((provider) => `- ${provider}: ${base}/api/auth/callback/${provider}`),
  ].join("\n");
}
