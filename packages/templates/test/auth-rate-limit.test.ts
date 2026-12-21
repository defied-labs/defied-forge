import { describe, expect, it } from "vitest";
// The generated app's own module (copied verbatim into every auth project), tested as it ships.
import { onlyAuthEndpoints } from "../templates/auth-better-auth/src/lib/auth-rate-limit";

/**
 * Better Auth's rate limiter runs before routing and writes a counter row per client and path: without this rule,
 * every request to a made-up /api/auth/<anything> adds a row to rate_limit. The rule keeps the limits Better Auth
 * already chose for its own endpoints (sign-in: 3 per 10 s) and skips everything else.
 */
const endpoints = [
  { path: "/sign-in/email" },
  { path: "/sign-up/email" },
  { path: "/reset-password/:token" },
  { path: "/callback/:id" },
  {},
];
const rule = onlyAuthEndpoints(() => endpoints);
const current = { window: 10, max: 3 };
const at = (path: string) => rule(new Request(`http://localhost:3000/api/auth${path}`), current);

describe("onlyAuthEndpoints (generated src/lib/auth-rate-limit.ts)", () => {
  it.each(["/sign-in/email", "/sign-up/email", "/sign-in/email/", "/reset-password/abc123", "/callback/github"])(
    "keeps Better Auth's limit on %s",
    (path) => {
      expect(at(path)).toBe(current);
    },
  );

  it.each(["/nope", "/sign-in", "/sign-in/email/extra", "/reset-password", "/reset-password/a/b", "/callback/"])(
    "writes no counter for %s",
    (path) => {
      expect(at(path)).toBe(false);
    },
  );

  it("reads the endpoints when called, not when created (the instance doesn't exist yet)", () => {
    let list: { path?: string }[] = [];
    const lazy = onlyAuthEndpoints(() => list);
    const request = new Request("http://localhost:3000/api/auth/sign-in/email");
    expect(lazy(request, current)).toBe(false);
    list = [{ path: "/sign-in/email" }];
    expect(lazy(request, current)).toBe(current);
  });

  it("treats a path parameter as one segment, and special characters literally", () => {
    const dotted = onlyAuthEndpoints(() => [{ path: "/a.b/:id" }]);
    expect(dotted(new Request("http://x/api/auth/a.b/1"), current)).toBe(current);
    expect(dotted(new Request("http://x/api/auth/aXb/1"), current)).toBe(false);
  });
});
