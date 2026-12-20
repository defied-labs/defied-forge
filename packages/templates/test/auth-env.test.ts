import { afterEach, describe, expect, it, vi } from "vitest";
import { VERSIONS } from "../src/versions";
// The generated app's own module (copied verbatim into every auth project), tested as it ships.
import { assertAuthEnv, authEnvProblems, isDevelopmentBuild } from "../templates/auth-better-auth/src/lib/auth-env";

const base = {
  BETTER_AUTH_URL: "https://app.example.com",
  BETTER_AUTH_SECRET: "s".repeat(44), // what the CLI writes: 32 random bytes, base64
};

describe("authEnvProblems (generated src/lib/auth-env.ts)", () => {
  it.each([
    { AUTH_IP_HEADER: "cf-connecting-ip" },
    { TRUSTED_PROXIES: "10.0.0.5" },
    { TRUSTED_PROXIES: "10.0.0.0/8, 2001:db8::/32" },
    { TRUSTED_PROXIES: "::ffff:10.0.0.5" },
    // Cloudflare's published ranges are the widest a real deployment lists.
    { TRUSTED_PROXIES: "173.245.48.0/20, 104.16.0.0/13, 2400:cb00::/32, 2c0f:f248::/32" },
    { TRUSTED_PROXIES: "2001:db8::/32" },
    // Better Auth reads these IPv4-mapped forms as IPv4 ranges (normalizeIP), so the IPv4 minimum applies.
    { TRUSTED_PROXIES: "::ffff:10.0.0.0/8, ::ffff:a00:0/8" },
    { AUTH_IP_HEADER: "x-real-ip", TRUSTED_PROXIES: "192.168.1.1/32" },
  ])("accepts a usable client-IP source: %o", (env) => {
    expect(authEnvProblems({ ...base, ...env })).toEqual([]);
  });

  // Each of these used to pass a "is it set?" check while Better Auth silently fell back to a spoofable
  // single x-forwarded-for value (blank lists), dropped the entry with a warning (what its own parser refuses),
  // trusted half the internet as proxies, or found no IP at all (one shared limit for everyone).
  it.each([
    [{}, /AUTH_IP_HEADER or TRUSTED_PROXIES/],
    [{ AUTH_IP_HEADER: " " }, /AUTH_IP_HEADER or TRUSTED_PROXIES/],
    [{ AUTH_IP_HEADER: "," }, /AUTH_IP_HEADER or TRUSTED_PROXIES/],
    [{ AUTH_IP_HEADER: "x forwarded for" }, /AUTH_IP_HEADER/],
    [{ AUTH_IP_HEADER: "x-real-ip:" }, /AUTH_IP_HEADER/],
    [{ AUTH_IP_HEADER: "forwarded" }, /Forwarded/],
    [{ AUTH_IP_HEADER: "x-real-ip, Forwarded" }, /Forwarded/],
    [{ TRUSTED_PROXIES: "*" }, /TRUSTED_PROXIES/],
    [{ TRUSTED_PROXIES: "lb.internal" }, /TRUSTED_PROXIES/],
    [{ TRUSTED_PROXIES: "0.0.0.0/0" }, /TRUSTED_PROXIES/],
    [{ TRUSTED_PROXIES: "::/0" }, /TRUSTED_PROXIES/],
    [{ TRUSTED_PROXIES: "10.0.0.0/33" }, /TRUSTED_PROXIES/],
    [{ TRUSTED_PROXIES: "10.0.0.0/8/1" }, /TRUSTED_PROXIES/],
    [{ TRUSTED_PROXIES: "10.0.0.5, nope" }, /TRUSTED_PROXIES/],
    [{ TRUSTED_PROXIES: "::ffff:10.0.0.0/104" }, /TRUSTED_PROXIES/],
    [{ TRUSTED_PROXIES: "fe80::1%eth0" }, /TRUSTED_PROXIES/],
    [{ TRUSTED_PROXIES: "0.0.0.0/1, 128.0.0.0/1" }, /TRUSTED_PROXIES/],
    [{ TRUSTED_PROXIES: "10.0.0.0/7" }, /TRUSTED_PROXIES/],
    [{ TRUSTED_PROXIES: "2001::/15" }, /TRUSTED_PROXIES/],
    // Wider than /32 includes ranges anyone can rent (2001::/16 holds Hurricane Electric's free tunnels).
    [{ TRUSTED_PROXIES: "2001:db8::/16" }, /TRUSTED_PROXIES/],
    [{ TRUSTED_PROXIES: "2600::/31" }, /TRUSTED_PROXIES/],
    // IPv6 with a dotted tail, not ::ffff:-mapped: Better Auth reads them as IPv6 (2600::/8), not IPv4.
    [{ TRUSTED_PROXIES: "2600::1.2.3.4/8" }, /TRUSTED_PROXIES/],
    [{ TRUSTED_PROXIES: "2a01::0.0.0.0/8" }, /TRUSTED_PROXIES/],
    [{ TRUSTED_PROXIES: "::ffff:1:2:3:4/8" }, /TRUSTED_PROXIES/],
    [{ TRUSTED_PROXIES: "::ffff:0.0.0.0/1" }, /TRUSTED_PROXIES/],
  ])("refuses %o", (env, message) => {
    const problems = authEnvProblems({ ...base, ...env });
    expect(problems.length).toBeGreaterThan(0);
    expect(problems.join("\n")).toMatch(message);
  });

  // Better Auth refuses its public default secret only when NODE_ENV is "production" at runtime (and TEST unset):
  // `NODE_ENV=staging next start` would sign sessions and email-verification tokens with it.
  it.each([
    { BETTER_AUTH_SECRET: undefined },
    { BETTER_AUTH_SECRET: "" },
    { BETTER_AUTH_SECRET: "s".repeat(31) },
    { BETTER_AUTH_SECRET: " ".repeat(40) },
    { BETTER_AUTH_SECRET: `${"s".repeat(16)}${" ".repeat(20)}${"s".repeat(15)}` },
    // Better Auth's public default: long enough, and anyone can sign tokens with it.
    { BETTER_AUTH_SECRET: "better-auth-secret-12345678901234567890" },
  ])("refuses a missing, short, blank or public secret: %o", (secret) => {
    const problems = authEnvProblems({ ...base, AUTH_IP_HEADER: "x-real-ip", ...secret });
    expect(problems.join("\n")).toMatch(/BETTER_AUTH_SECRET/);
  });

  // Better Auth prefers BETTER_AUTH_SECRETS (rotation list) over BETTER_AUTH_SECRET, so it would bypass the checks.
  it("refuses BETTER_AUTH_SECRETS, which would replace the checked secret", () => {
    const problems = authEnvProblems({ ...base, AUTH_IP_HEADER: "x-real-ip", BETTER_AUTH_SECRETS: "1:short" });
    expect(problems.join("\n")).toMatch(/BETTER_AUTH_SECRETS/);
  });

  // Over plain HTTP the session cookie loses Secure. Localhost stays allowed: the local .env runs `pnpm start` on it.
  it.each([
    ["https://app.example.com", true],
    ["http://localhost:3000", true],
    ["http://127.0.0.1:3000", true],
    ["http://[::1]:3000", true],
    ["http://app.example.com", false],
    ["http://localhost.evil.example", false],
    ["app.example.com", false],
    ["ftp://app.example.com", false],
  ])("BETTER_AUTH_URL %s usable: %s", (url, usable) => {
    const problems = authEnvProblems({ ...base, AUTH_IP_HEADER: "x-real-ip", BETTER_AUTH_URL: url });
    expect(problems.some((problem) => problem.includes("BETTER_AUTH_URL"))).toBe(!usable);
  });

  it("refuses a missing BETTER_AUTH_URL, alongside the secret and the IP problem", () => {
    const problems = authEnvProblems({});
    expect(problems).toHaveLength(3);
    expect(problems.join("\n")).toMatch(/BETTER_AUTH_URL/);
  });

  it("validates proxies with Better Auth's own parser, pinned to Better Auth's version", () => {
    expect(VERSIONS["@better-auth/core"]).toBe(VERSIONS["better-auth"]);
  });
});

// Without TRUSTED_PROXIES, Better Auth takes x-forwarded-for as sent: behind a proxy that appends to it (nginx's
// default proxy_add_x_forwarded_for) or with the app port reachable, every request can pick a new IP and sign-in is
// never rate limited. Only a local production run (the CLI's .env, docker compose on 127.0.0.1) keeps it.
describe("x-forwarded-for in AUTH_IP_HEADER (generated src/lib/auth-env.ts)", () => {
  it.each([
    { AUTH_IP_HEADER: "x-forwarded-for" },
    { AUTH_IP_HEADER: "X-Forwarded-For" },
    { AUTH_IP_HEADER: " x-forwarded-for , " },
    // Better Auth falls back to the next header whenever x-real-ip is missing.
    { AUTH_IP_HEADER: "x-real-ip, x-forwarded-for" },
  ])("refuses it on a server without TRUSTED_PROXIES: %o", (env) => {
    expect(authEnvProblems({ ...base, ...env }).join("\n")).toMatch(/x-forwarded-for.*TRUSTED_PROXIES/);
  });

  it.each([
    { BETTER_AUTH_URL: "http://localhost:3000" },
    { BETTER_AUTH_URL: "http://127.0.0.1:4100" },
    { BETTER_AUTH_URL: "http://[::1]:3000" },
    { TRUSTED_PROXIES: "10.0.0.5" },
  ])("accepts it on this machine, or with TRUSTED_PROXIES: %o", (env) => {
    expect(authEnvProblems({ ...base, AUTH_IP_HEADER: "x-forwarded-for", ...env })).toEqual([]);
  });
});

// Next inlines all three at build time; here they are read at call time, so stubbing them reproduces each build.
describe("isDevelopmentBuild (generated src/lib/auth-env.ts)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  function stub(nodeEnv: string, devServer: string | undefined, runtime: string | undefined): void {
    vi.stubEnv("NODE_ENV", nodeEnv);
    vi.stubEnv("__NEXT_DEV_SERVER", devServer);
    vi.stubEnv("NEXT_RUNTIME", runtime);
  }

  it.each([
    ["a development build on Node", "development", "", "nodejs", true],
    ["a development build on the edge runtime", "development", "", "edge", true],
    ["next dev", "development", "1", "nodejs", false],
    ["a production build", "production", "", "nodejs", false],
    // auth.ts imported by a tsx script or the user's own tests with NODE_ENV=development: not a Next server bundle.
    ["code outside Next with NODE_ENV=development", "development", undefined, undefined, false],
  ])("%s: %s", (_name, nodeEnv, devServer, runtime, expected) => {
    stub(nodeEnv, devServer, runtime);
    expect(isDevelopmentBuild()).toBe(expected);
  });

  it("lets code outside Next run with NODE_ENV=development", () => {
    stub("development", undefined, undefined);
    expect(() => assertAuthEnv({})).not.toThrow();
  });

  it("still refuses a development build served outside next dev", () => {
    stub("development", "", "nodejs");
    expect(() => assertAuthEnv({})).toThrow(/ALLOW_DEVELOPMENT_BUILD=1/);
  });
});
