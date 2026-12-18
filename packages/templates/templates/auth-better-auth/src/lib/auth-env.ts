import { findInvalidTrustedProxies, normalizeIP } from "@better-auth/core/utils/ip";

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
// tunnel): trusted as a proxy, such an address picks its own client IP. Cloudflare's widest IPv6 ranges are /32.
const MIN_PREFIX = { ipv4: 8, ipv6: 32 };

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

/** BETTER_AUTH_URL problems: unset, not a URL, or plain HTTP (the session cookie loses Secure) outside localhost. */
function urlProblems(value: string | undefined): string[] {
  if (!value) return ["BETTER_AUTH_URL is not set: use the app's public URL (https://...)."];
  const url = URL.canParse(value) ? new URL(value) : undefined;
  const local = url?.protocol === "http:" && LOCALHOST.has(url.hostname);
  if (url?.protocol === "https:" || local) return [];
  return [`BETTER_AUTH_URL must be an https:// URL (http:// only for localhost): ${value} is not one.`];
}

/** Secret problems. Better Auth prefers BETTER_AUTH_SECRETS when it is set, so that one would bypass these checks. */
function secretProblems(env: NodeJS.ProcessEnv): string[] {
  const secret = env.BETTER_AUTH_SECRET ?? "";
  const problems: string[] = [];
  if (secret.replace(/\s/g, "").length < 32 || secret === BETTER_AUTH_DEFAULT_SECRET) {
    problems.push(
      "BETTER_AUTH_SECRET must be a random value of at least 32 characters: generate one with openssl rand -base64 32.",
    );
  }
  if (env.BETTER_AUTH_SECRETS) {
    problems.push("BETTER_AUTH_SECRETS is not supported here: unset it and use BETTER_AUTH_SECRET.");
  }
  return problems;
}

/**
 * What stops auth from running in production; empty when nothing does. Rate limiting keys on the client IP, and
 * Better Auth falls back to a single x-forwarded-for value, which any client can send when no proxy sets it, when the
 * settings are missing or unusable (blank lists, entries that aren't addresses). So each must be set and valid. The
 * secret too: Better Auth refuses its public default only when NODE_ENV says production at runtime.
 */
export function authEnvProblems(env: NodeJS.ProcessEnv = process.env): string[] {
  const problems = [...urlProblems(env.BETTER_AUTH_URL), ...secretProblems(env)];
  const headers = list(env.AUTH_IP_HEADER) ?? [];
  const proxies = list(env.TRUSTED_PROXIES) ?? [];
  problems.push(...headerProblems(headers));
  const badProxies = invalidProxies(proxies);
  if (badProxies.length > 0) {
    problems.push(
      `TRUSTED_PROXIES accepts IPs and CIDR ranges of at least /${MIN_PREFIX.ipv4} (IPv4) or /${MIN_PREFIX.ipv6} (IPv6): ${badProxies.join(", ")} is not one.`,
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
 * Throws in production when auth can't run safely. NODE_ENV is inlined at build time: built code always reads
 * "production", `next dev` reads "development", whatever the environment says when the server starts.
 */
export function assertAuthEnv(): void {
  if (process.env.NODE_ENV !== "production") return;
  const problems = authEnvProblems();
  if (problems.length > 0) throw new Error(`Auth can't run in production:\n- ${problems.join("\n- ")}`);
}
