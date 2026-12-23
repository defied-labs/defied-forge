import { normalizePathname } from "@better-auth/core/utils/url";

type Rule = { window: number; max: number };
/** `getAuth().api` (each endpoint carries its `path`), or a list of them. */
type Endpoints = Readonly<Record<string, { path?: string }>> | readonly { path?: string }[];

type Options = Readonly<{
  /** Better Auth's `basePath` (where src/app/api/auth/[...all] serves it). */
  basePath: string;
  /** The OAuth provider ids Better Auth has (its context's socialProviders, plugins' included), read per request. */
  providers: () => readonly string[] | Promise<readonly string[]>;
}>;

/** The OAuth callback: counted once per provider Better Auth has, never for a made-up or disabled one. */
const CALLBACK = "/callback/:id";
/** The reset link's landing page: only redirects, its token is never guessable, so never counted. */
const RESET_LINK = "/reset-password/:token";

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A route path as a pattern: a parameter (`:id`) is one path segment, everything else literal. */
const routePattern = (path: string) => `^${escapeRegExp(path).replace(/:[^/]+/g, "[^/]+")}$`;

/**
 * The paths whose requests are counted. A path parameter would be a counter row per made-up value: the reset link
 * is never counted, the callback only per provider. Any other parameter (a plugin's endpoint) is counted for every
 * value: a row per value, but never unlimited.
 */
function counted(source: Endpoints, providers: readonly string[]): RegExp[] {
  const paths = Object.values(source).flatMap((endpoint) => (endpoint.path ? [endpoint.path] : []));
  const others = paths.filter((path) => path !== CALLBACK && path !== RESET_LINK).map(routePattern);
  const callback = (id: string) => `^${escapeRegExp(CALLBACK.replace(":id", id))}$`;
  const callbacks = paths.includes(CALLBACK) ? providers.map(callback) : [];
  return [...others, ...callbacks].map((pattern) => new RegExp(pattern));
}

/** Whether the request is under `basePath`, which the endpoint paths are relative to. */
function underBasePath(url: string, basePath: string): boolean {
  try {
    const pathname = new URL(url).pathname;
    const base = basePath.replace(/\/+$/, "");
    return pathname === base || pathname.startsWith(`${base}/`);
  } catch {
    return false;
  }
}

/**
 * A `rateLimit.customRules` rule for every path: Better Auth's own endpoints keep the limit it chose (sign-in: 3 per
 * 10 seconds), anything else is not counted. Its rate limiter runs before routing and writes a counter row per client
 * and path, so without this each request to a made-up /api/auth/<anything> would add a row to rate_limit.
 * A request it can't place under `basePath` keeps the limit (fails closed: never unlimited by mistake).
 * `endpoints` is read per request (the Better Auth instance doesn't exist yet when its options are written); the
 * patterns are rebuilt only when the endpoints or the providers change.
 */
export function onlyAuthEndpoints(endpoints: () => Endpoints, { basePath, providers }: Options) {
  let cache: { source: Endpoints; key: string; patterns: RegExp[] } | undefined;
  return async (request: Request, current: Rule): Promise<Rule | false> => {
    if (!underBasePath(request.url, basePath)) return current;
    const source = endpoints();
    const enabled = await providers();
    const key = enabled.join("\n");
    if (cache?.source !== source || cache.key !== key) {
      cache = { source, key, patterns: counted(source, enabled) };
    }
    const path = normalizePathname(request.url, basePath);
    return cache.patterns.some((known) => known.test(path)) ? current : false;
  };
}
