import { afterEach, describe, expect, it, vi } from "vitest";
import { authBetterAuth } from "../src/modules/auth-better-auth";
import { VERSIONS } from "../src/versions";
// The generated app's own module (copied verbatim into every auth project), tested as it ships.
import {
  assertAuthEnv,
  authEnvProblems,
  devRequestProblem,
  isDevelopmentBuild,
} from "../templates/auth-better-auth/src/lib/auth-env";

const base = {
  BETTER_AUTH_URL: "https://app.example.com",
  BETTER_AUTH_SECRET: "q3T9vZ1mK8pR2xW7nB4cY6hJ0sL5dF3gA9eU1iO7tMw=", // what the CLI writes: 32 random bytes, base64
};

describe("authEnvProblems (generated src/lib/auth-env.ts)", () => {
  it.each([
    { AUTH_IP_HEADER: "cf-connecting-ip" },
    { TRUSTED_PROXIES: "10.0.0.5" },
    { TRUSTED_PROXIES: "10.0.0.0/8, 2001:db8::/32" },
    { TRUSTED_PROXIES: "::ffff:10.0.0.5" },
    // Cloudflare's published ranges (cloudflare.com/ips, 21/12/2026) are the widest a real deployment lists.
    {
      TRUSTED_PROXIES:
        "173.245.48.0/20, 104.16.0.0/13, 172.64.0.0/13, 2400:cb00::/32, 2606:4700::/32, 2803:f800::/32, 2405:b500::/32, 2405:8100::/32, 2a06:98c0::/29, 2c0f:f248::/32",
    },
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
    // Wider than /29 includes ranges anyone can rent (2001::/16 holds Hurricane Electric's free tunnels).
    [{ TRUSTED_PROXIES: "2001:db8::/16" }, /TRUSTED_PROXIES/],
    [{ TRUSTED_PROXIES: "2600::/28" }, /TRUSTED_PROXIES/],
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

  // Varied but short: the 32-character floor itself refuses these, not the distinct-characters check.
  it.each(["0123456789abcdefghijklmnopqrstu", "Zq7+Vb3/kR9zX2mT8wLp4Hs6Nc1Jd5F"])(
    "refuses a secret under 32 characters even with 16+ distinct ones: %s",
    (secret) => {
      expect(secret).toHaveLength(31);
      const problems = authEnvProblems({ ...base, AUTH_IP_HEADER: "x-real-ip", BETTER_AUTH_SECRET: secret });
      expect(problems.join("\n")).toMatch(/BETTER_AUTH_SECRET must be .*at least 32 characters/);
    },
  );

  // Better Auth signs with the string as it is: a space or line break pasted with it is part of the secret, and a
  // secret padded with spaces to 32 is shorter than it looks. One rule for the whole string: no whitespace at all.
  const RANDOM = "q3T9vZ1mK8pR2xW7nB4cY6hJ0sL5dF3gA9eU1iO7tMw=";
  it.each([` ${RANDOM}`, `${RANDOM}\n`, `${RANDOM.slice(0, 20)} ${RANDOM.slice(20)}`, `${RANDOM}\t`])(
    "refuses a secret with whitespace anywhere: %j",
    (secret) => {
      const problems = authEnvProblems({ ...base, AUTH_IP_HEADER: "x-real-ip", BETTER_AUTH_SECRET: secret });
      expect(problems.join("\n")).toMatch(/BETTER_AUTH_SECRET contains whitespace/);
    },
  );

  // Long enough, and guessable: a repeated character or a short pattern. A random base64/hex secret has 16+ distinct
  // characters (32 random bytes in base64: ≈ 27 on average).
  it.each(["a".repeat(32), "ab".repeat(20), "password".repeat(4), "0123456789abcde".repeat(3)])(
    "refuses a secret with fewer than 16 distinct characters: %s",
    (secret) => {
      const problems = authEnvProblems({ ...base, AUTH_IP_HEADER: "x-real-ip", BETTER_AUTH_SECRET: secret });
      expect(problems.join("\n")).toMatch(/BETTER_AUTH_SECRET.*distinct/);
    },
  );

  it.each(["0123456789abcdef".repeat(2), "2f9c1e7a8b4d6035e1f2a9c7b8d4e6f0a1b2c3d4e5f60718293a4b5c6d7e8f90"])(
    "accepts a hex or base64 random secret: %s",
    (secret) => {
      expect(authEnvProblems({ ...base, AUTH_IP_HEADER: "x-real-ip", BETTER_AUTH_SECRET: secret })).toEqual([]);
    },
  );

  // Better Auth adds BETTER_AUTH_TRUSTED_ORIGINS to the trusted origins (callbackURL, CSRF): http://localhost there
  // would let any local page post forms to the app. Extra origins belong in auth.ts, where they are reviewed.
  it.each(["https://admin.example.com", "http://localhost:3000", "*"])(
    "refuses BETTER_AUTH_TRUSTED_ORIGINS=%s",
    (origins) => {
      const problems = authEnvProblems({ ...base, AUTH_IP_HEADER: "x-real-ip", BETTER_AUTH_TRUSTED_ORIGINS: origins });
      expect(problems.join("\n")).toMatch(/BETTER_AUTH_TRUSTED_ORIGINS/);
    },
  );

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
// .env.example states the narrowest proxy ranges; they must be the guard's, or deployments follow the wrong number.
describe("TRUSTED_PROXIES in .env.example", () => {
  const env = Array.isArray(authBetterAuth.env) ? authBetterAuth.env : [];
  const description = env.find((variable) => variable.key === "TRUSTED_PROXIES")?.description ?? "";
  const stated = description.match(/at least \/(\d+) IPv4, \/(\d+) IPv6/);

  it.each([
    ["IPv4", 1, "10.0.0.0"],
    ["IPv6", 2, "2001:db8::"],
  ] as const)("names the guard's minimum %s prefix: that one passes, one bit wider is refused", (_, group, address) => {
    expect(stated, description).not.toBeNull();
    const prefix = Number(stated?.[group]);
    expect(authEnvProblems({ ...base, TRUSTED_PROXIES: `${address}/${prefix}` })).toEqual([]);
    expect(authEnvProblems({ ...base, TRUSTED_PROXIES: `${address}/${prefix - 1}` })).not.toEqual([]);
  });
});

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

// NODE_ENV is inlined at build time; here it is read at call time, so stubbing it reproduces a production build.
// Before these, only the Docker build test noticed assertAuthEnv not throwing in production.
describe("assertAuthEnv in a production build (generated src/lib/auth-env.ts)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  const production = () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("__NEXT_DEV_SERVER", "");
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
  };

  it("refuses to start with nothing configured, listing every problem", () => {
    production();
    expect(() => assertAuthEnv({})).toThrow(
      /Auth can't run in production:\n- BETTER_AUTH_URL[\s\S]*BETTER_AUTH_SECRET/,
    );
  });

  it("starts with a usable configuration", () => {
    production();
    expect(() => assertAuthEnv({ ...base, AUTH_IP_HEADER: "x-real-ip" })).not.toThrow();
  });

  // ALLOW_DEVELOPMENT_BUILD counts only for a development build, and only on http://localhost.
  it("ignores ALLOW_DEVELOPMENT_BUILD in a production build", () => {
    production();
    expect(() => assertAuthEnv({ ALLOW_DEVELOPMENT_BUILD: "1", BETTER_AUTH_URL: "http://localhost:3000" })).toThrow(
      /BETTER_AUTH_SECRET/,
    );
  });

  it("refuses ALLOW_DEVELOPMENT_BUILD=1 for a development build with a public BETTER_AUTH_URL", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("__NEXT_DEV_SERVER", "");
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    expect(() => assertAuthEnv({ ALLOW_DEVELOPMENT_BUILD: "1", BETTER_AUTH_URL: "https://app.example.com" })).toThrow(
      /development build/,
    );
    expect(() =>
      assertAuthEnv({ ALLOW_DEVELOPMENT_BUILD: "1", BETTER_AUTH_URL: "http://localhost:3000" }),
    ).not.toThrow();
  });
});

// `next dev` turns rate limiting and every production check off: serving a public URL with it is production without
// the guards.
describe("assertAuthEnv under next dev (generated src/lib/auth-env.ts)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  const nextDev = () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("__NEXT_DEV_SERVER", "1");
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
  };

  it.each([
    "https://app.example.com",
    "http://192.168.1.20:3000",
    "https://abc.ngrok.app",
    "http://localhost.evil.example",
  ])("refuses BETTER_AUTH_URL=%s", (url) => {
    nextDev();
    expect(() => assertAuthEnv({ BETTER_AUTH_URL: url })).toThrow(/next dev.*localhost/s);
  });

  it.each([undefined, "http://localhost:3000", "http://127.0.0.1:4100", "http://[::1]:3000", "https://localhost:3443"])(
    "runs with BETTER_AUTH_URL=%s",
    (url) => {
      nextDev();
      expect(() => assertAuthEnv({ BETTER_AUTH_URL: url })).not.toThrow();
    },
  );
  // Better Auth 1.7 takes its base URL from the first of these that is set (BASE_URL only when it isn't "/"): a public
  // URL in any of them is a public dev server, while BETTER_AUTH_URL alone stays unset.
  it.each([
    "NEXT_PUBLIC_BETTER_AUTH_URL",
    "PUBLIC_BETTER_AUTH_URL",
    "NUXT_PUBLIC_BETTER_AUTH_URL",
    "NUXT_PUBLIC_AUTH_URL",
    "BASE_URL",
  ])("refuses a public URL in %s, which Better Auth also reads", (name) => {
    nextDev();
    expect(() => assertAuthEnv({ [name]: "https://app.example.com" })).toThrow(/next dev.*localhost/s);
  });

  it("follows Better Auth's order: the first variable set is the base URL", () => {
    nextDev();
    const local = "http://localhost:3000";
    expect(() =>
      assertAuthEnv({ BETTER_AUTH_URL: local, NEXT_PUBLIC_BETTER_AUTH_URL: "https://app.example.com" }),
    ).not.toThrow();
    expect(() => assertAuthEnv({ BASE_URL: "/", NUXT_PUBLIC_AUTH_URL: "https://app.example.com" })).toThrow(/next dev/);
    expect(() => assertAuthEnv({ BASE_URL: "/" })).not.toThrow();
  });
});

// A tunnel (cloudflared, ngrok, ssh -R) or `-H 0.0.0.0` puts next dev, with rate limiting off, in front of other
// people while BETTER_AUTH_URL stays localhost. Next fills x-forwarded-host/for itself (from Host and the socket), so
// the values tell: a request from this machine's browser has a local Host and only loopback hops.
describe("devRequestProblem (generated src/lib/auth-env.ts)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  const request = (headers: Record<string, string>) => new Request("http://localhost:3000/api/auth/ok", { headers });
  const local = { host: "localhost:3000", "x-forwarded-host": "localhost:3000", "x-forwarded-for": "::1" };

  it("lets this machine's browser through: local Host, loopback hops (what Next fills in)", () => {
    vi.stubEnv("__NEXT_DEV_SERVER", "1");
    for (const headers of <Record<string, string>[]>[
      local,
      { host: "127.0.0.1:3101", "x-forwarded-host": "127.0.0.1:3101", "x-forwarded-for": "127.0.0.1" },
      { host: "[::1]:3000", "x-forwarded-for": "::ffff:127.0.0.1" },
    ]) {
      expect(devRequestProblem(request(headers)), JSON.stringify(headers)).toBeUndefined();
    }
  });

  it.each([
    ["a tunnel's Host", { ...local, host: "abc.trycloudflare.com", "x-forwarded-host": "abc.trycloudflare.com" }],
    ["a LAN Host (-H 0.0.0.0)", { ...local, host: "192.168.1.20:3000", "x-forwarded-host": "192.168.1.20:3000" }],
    ["a forwarded host behind a rewritten Host", { ...local, "x-forwarded-host": "abc.ngrok.app" }],
    ["a client address from a proxy", { ...local, "x-forwarded-for": "203.0.113.9" }],
    ["a client address before the loopback hop", { ...local, "x-forwarded-for": "203.0.113.9, 127.0.0.1" }],
    ["a LAN client", { ...local, "x-forwarded-for": "192.168.1.30" }],
    ["Cloudflare's client IP header", { ...local, "cf-connecting-ip": "203.0.113.9" }],
    ["a Forwarded header", { ...local, forwarded: "for=203.0.113.9" }],
    ["x-real-ip", { ...local, "x-real-ip": "203.0.113.9" }],
    ["no Host", { "x-forwarded-for": "::1" }],
    // Next always adds the socket's address: an empty header was sent to hide it (red-team).
    ["no x-forwarded-for at all", { host: "localhost:3000" }],
    ["an empty x-forwarded-for", { ...local, "x-forwarded-for": "" }],
    ["an x-forwarded-for of commas only", { ...local, "x-forwarded-for": " , ," }],
  ])("refuses %s under next dev", (_case, headers) => {
    vi.stubEnv("__NEXT_DEV_SERVER", "1");
    expect(devRequestProblem(request(headers))).toMatch(/next dev/);
  });

  it("checks nothing outside next dev (production has its own rate limits and IP rules)", () => {
    vi.stubEnv("__NEXT_DEV_SERVER", "");
    expect(devRequestProblem(request({ host: "app.example.com", "x-forwarded-for": "203.0.113.9" }))).toBeUndefined();
  });

  // Better Auth trusts BETTER_AUTH_TRUSTED_ORIGINS in every mode: under dev it would let a tunnel's page sign in.
  it("refuses BETTER_AUTH_TRUSTED_ORIGINS under next dev too", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("__NEXT_DEV_SERVER", "1");
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    expect(() => assertAuthEnv({ BETTER_AUTH_TRUSTED_ORIGINS: "https://abc.trycloudflare.com" })).toThrow(
      /BETTER_AUTH_TRUSTED_ORIGINS/,
    );
    expect(() => assertAuthEnv({ BETTER_AUTH_TRUSTED_ORIGINS: " " })).not.toThrow();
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
