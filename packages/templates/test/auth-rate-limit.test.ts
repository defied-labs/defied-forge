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
  // A plugin's endpoint with a parameter (oAuthProxy): unknown to the rule, so it stays limited.
  { path: "/callback/:id/oauth-proxy" },
  {},
];
// Better Auth's own list (its context's socialProviders, plugins' included), which it gives asynchronously.
let providers: string[] = ["github"];
const rule = onlyAuthEndpoints(() => endpoints, { basePath: "/api/auth", providers: async () => providers });
const current = { window: 10, max: 3 };
const at = (path: string) => rule(new Request(`http://localhost:3000/api/auth${path}`), current);

describe("onlyAuthEndpoints (generated src/lib/auth-rate-limit.ts)", () => {
  it.each(["/sign-in/email", "/sign-up/email", "/sign-in/email/", "/callback/github"])(
    "keeps Better Auth's limit on %s",
    async (path) => {
      expect(await at(path)).toBe(current);
    },
  );

  // Fails closed: a parameter the rule doesn't know is counted (a row per value, but limited), never let through.
  it.each(["/callback/github/oauth-proxy", "/callback/anything/oauth-proxy"])(
    "keeps the limit on %s, a parameter it has no rule for",
    async (path) => {
      expect(await at(path)).toBe(current);
    },
  );

  it.each([
    "/nope",
    "/sign-in",
    "/sign-in/email/extra",
    "/reset-password",
    "/reset-password/a/b",
    "/callback/",
    // Every made-up value of a path parameter would be a row of its own: the reset link's token is
    // never counted, a callback only for a provider that is turned on.
    "/reset-password/abc123",
    "/callback/google",
    "/callback/GitHub",
  ])("writes no counter for %s", async (path) => {
    expect(await at(path)).toBe(false);
  });

  it("writes no counter for random callback provider ids", async () => {
    for (let i = 0; i < 10; i++) expect(await at(`/callback/${Math.random().toString(36).slice(2)}`)).toBe(false);
  });

  it("reads the enabled providers per request (credentials are read at request time)", async () => {
    providers = [];
    expect(await at("/callback/github")).toBe(false);
    providers = ["github", "keycloak"];
    expect(await at("/callback/keycloak")).toBe(current);
    providers = ["github"];
  });

  // The rule can only recognise paths under Better Auth's basePath: anything else reaching the limiter keeps the
  // limit it was given instead of silently going unlimited.
  it.each([
    "http://localhost:3000/auth/sign-in/email",
    "http://localhost:3000/api/authx/sign-in/email",
    "http://localhost:3000/",
  ])("keeps the limit on %s, outside the base path (fails closed)", async (url) => {
    expect(await rule(new Request(url), current)).toBe(current);
  });

  it("keeps the limit when the URL can't be read", async () => {
    expect(await rule({ url: "not a url" } as Request, current)).toBe(current);
  });

  it("reads the endpoints when called, not when created (the instance doesn't exist yet)", async () => {
    let list: { path?: string }[] = [];
    const lazy = onlyAuthEndpoints(() => list, { basePath: "/api/auth", providers: () => [] });
    const request = new Request("http://localhost:3000/api/auth/sign-in/email");
    expect(await lazy(request, current)).toBe(false);
    list = [{ path: "/sign-in/email" }];
    expect(await lazy(request, current)).toBe(current);
  });

  it("treats special characters in paths and provider ids literally", async () => {
    const dotted = onlyAuthEndpoints(() => [{ path: "/a.b/c" }, { path: "/callback/:id" }], {
      basePath: "/api/auth",
      providers: () => ["x.y"],
    });
    expect(await dotted(new Request("http://x/api/auth/a.b/c"), current)).toBe(current);
    expect(await dotted(new Request("http://x/api/auth/aXb/c"), current)).toBe(false);
    expect(await dotted(new Request("http://x/api/auth/callback/x.y"), current)).toBe(current);
    expect(await dotted(new Request("http://x/api/auth/callback/xzy"), current)).toBe(false);
  });
});
