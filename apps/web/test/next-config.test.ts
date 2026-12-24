// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

/** next.config.ts as Next loads it, with NODE_ENV set first (the header list is built at import). */
async function loadConfig(nodeEnv: "production" | "development") {
  vi.resetModules();
  vi.stubEnv("NODE_ENV", nodeEnv);
  try {
    return (await import("../next.config")).default;
  } finally {
    vi.unstubAllEnvs();
  }
}

// The same set generated projects send (packages/templates/templates/base/next.config.ts).
const HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Content-Security-Policy": "frame-ancestors 'none'",
  "Referrer-Policy": "strict-origin-when-cross-origin",
};

describe("site next.config", () => {
  it("sends the security headers on every path, HSTS only in production, and no X-Powered-By", async () => {
    const production = await loadConfig("production");
    expect(production.poweredByHeader).toBe(false);
    const rules = (await production.headers?.()) ?? [];
    expect(rules.map((rule) => rule.source)).toEqual(["/:path*"]);
    expect(Object.fromEntries(rules[0]?.headers.map(({ key, value }) => [key, value]) ?? [])).toEqual({
      ...HEADERS,
      "Strict-Transport-Security": "max-age=63072000; includeSubDomains",
    });

    const development = await loadConfig("development");
    const devRules = (await development.headers?.()) ?? [];
    expect(Object.fromEntries(devRules[0]?.headers.map(({ key, value }) => [key, value]) ?? [])).toEqual(HEADERS);
  });
});
