import { afterEach, describe, expect, it, vi } from "vitest";
import { assertAuthEnv, authEnvProblems, mayWriteLinks } from "./auth-env";

// The checks that stop a production server from starting with unsafe auth settings (src/instrumentation.ts runs them).
// Keep these passing when you change auth-env.ts: each one is a way to deploy an app anyone can break into.

/** What a deployment behind a proxy that sets X-Real-IP needs. */
const DEPLOYED = {
  NODE_ENV: "production" as const,
  BETTER_AUTH_URL: "https://app.example.com",
  BETTER_AUTH_SECRET: "q7Vb3kR9zX2mT8wLp4Hs6Nc1Jd5Fg0Ya+Ue/Ko=",
  AUTH_IP_HEADER: "x-real-ip",
};

describe("authEnvProblems", () => {
  // Without RESEND_API_KEY a deployed app sends no email (a warning at startup, not a refusal).
  it("refuses a Resend key without a usable EMAIL_FROM, and accepts no key at all", () => {
    expect(authEnvProblems({ ...DEPLOYED, RESEND_API_KEY: "re_x" })).toEqual([expect.stringContaining("EMAIL_FROM")]);
    expect(authEnvProblems({ ...DEPLOYED, RESEND_API_KEY: "re_x", EMAIL_FROM: "hello@app.example.com" })).toEqual([]);
  });

  it("accepts a complete production environment", () => {
    expect(authEnvProblems(DEPLOYED)).toEqual([]);
    expect(authEnvProblems({ ...DEPLOYED, AUTH_IP_HEADER: "", TRUSTED_PROXIES: "10.0.0.0/8" })).toEqual([]);
  });

  it.each([
    ["no URL", { BETTER_AUTH_URL: "" }, "BETTER_AUTH_URL is not set"],
    ["a public http URL (the session cookie loses Secure)", { BETTER_AUTH_URL: "http://app.example.com" }, "https://"],
    ["no secret", { BETTER_AUTH_SECRET: "" }, "BETTER_AUTH_SECRET"],
    ["a short secret", { BETTER_AUTH_SECRET: "too-short" }, "BETTER_AUTH_SECRET"],
    // 31 characters, all different: refused by the 32-character floor, not by the distinct-characters check.
    ["a varied secret under 32 characters", { BETTER_AUTH_SECRET: "0123456789abcdefghijklmnopqrstu" }, "at least 32"],
    [
      "a secret with a pasted line break",
      { BETTER_AUTH_SECRET: "q7Vb3kR9zX2mT8wLp4Hs6Nc1Jd5Fg0Ya+Ue/Ko=\n" },
      "contains whitespace",
    ],
    [
      "Better Auth's public default secret",
      { BETTER_AUTH_SECRET: "better-auth-secret-12345678901234567890" },
      "BETTER_AUTH_SECRET",
    ],
    ["a repetitive secret", { BETTER_AUTH_SECRET: "password".repeat(5) }, "distinct characters"],
    ["no client IP source", { AUTH_IP_HEADER: "" }, "AUTH_IP_HEADER or TRUSTED_PROXIES"],
    ["x-forwarded-for with no trusted proxy", { AUTH_IP_HEADER: "x-forwarded-for" }, "TRUSTED_PROXIES"],
    ["every address as a proxy", { AUTH_IP_HEADER: "", TRUSTED_PROXIES: "0.0.0.0/0" }, "TRUSTED_PROXIES accepts"],
    [
      "extra trusted origins from the environment",
      { BETTER_AUTH_TRUSTED_ORIGINS: "https://evil.example" },
      "BETTER_AUTH_TRUSTED_ORIGINS",
    ],
  ])("refuses %s", (_case, change, message) => {
    const problems = authEnvProblems({ ...DEPLOYED, ...change });
    expect(problems.join("\n")).toContain(message);
  });
});

// In a deployed app's log, a reset link hands any account to whoever reads it, and a verification link an address.
describe("mayWriteLinks", () => {
  it.each([
    ["deployed without an email provider", DEPLOYED, true, false],
    ["deployed with one", { ...DEPLOYED, RESEND_API_KEY: "re_x" }, true, true],
    ["a blank key", { ...DEPLOYED, RESEND_API_KEY: "  " }, true, false],
    ["a production run on this machine", { ...DEPLOYED, BETTER_AUTH_URL: "http://localhost:3000" }, true, true],
    [
      "a hostname that only starts with localhost",
      { ...DEPLOYED, BETTER_AUTH_URL: "http://localhost.evil.example" },
      true,
      false,
    ],
    ["no URL", { ...DEPLOYED, BETTER_AUTH_URL: "" }, true, false],
    ["next dev", { ...DEPLOYED, NODE_ENV: "development" as const }, false, true],
    ["a production build started with another NODE_ENV", { ...DEPLOYED, NODE_ENV: "test" as const }, true, false],
  ])("%s", (_case, env, production, expected) => {
    expect(mayWriteLinks(env, production)).toBe(expected);
  });
});

describe("assertAuthEnv", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("stops a production server that has a problem, and lets a correct one start", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(() => assertAuthEnv({ NODE_ENV: "production" })).toThrow("Auth can't run in production");
    expect(() => assertAuthEnv(DEPLOYED)).not.toThrow();
  });
});
