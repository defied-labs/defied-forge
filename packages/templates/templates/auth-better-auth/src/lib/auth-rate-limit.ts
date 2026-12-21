import { normalizePathname } from "@better-auth/core/utils/url";

type Rule = { window: number; max: number };
/** `getAuth().api` (each endpoint carries its `path`), or a list of them. */
type Endpoints = Readonly<Record<string, { path?: string }>> | readonly { path?: string }[];

/** Better Auth's route path (`/reset-password/:token`) as a regular expression: a parameter is one path segment. */
function pattern(path: string): RegExp {
  const literal = path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/:[^/]+/g, "[^/]+");
  return new RegExp(`^${literal}$`);
}

/**
 * A `rateLimit.customRules` rule for every path: Better Auth's own endpoints keep the limit it chose (sign-in: 3 per
 * 10 seconds), anything else is not counted. Its rate limiter runs before routing and writes a counter row per client
 * and path, so without this each request to a made-up /api/auth/<anything> would add a row to rate_limit.
 * `endpoints` is read per request (the Better Auth instance doesn't exist yet when its options are written); the
 * patterns are built once per endpoints object.
 */
export function onlyAuthEndpoints(endpoints: () => Endpoints) {
  let cache: { source: Endpoints; patterns: RegExp[] } | undefined;
  return (request: Request, current: Rule): Rule | false => {
    const source = endpoints();
    if (cache?.source !== source) {
      const paths = Object.values(source).flatMap((endpoint) => (endpoint.path ? [endpoint.path] : []));
      cache = { source, patterns: paths.map(pattern) };
    }
    const path = normalizePathname(request.url, "/api/auth");
    return cache.patterns.some((known) => known.test(path)) ? current : false;
  };
}
