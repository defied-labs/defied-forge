import { randomBytes } from "node:crypto";
import { expect, it } from "vitest";
import { sqlScalar } from "./database.js";
import { authPost } from "./http.js";
import { base, signUpVerified } from "./servers.js";
import { authIt, config, hasAuth } from "./stack.js";

/** What a client can't do: oversized input, rate limits, rows written for made-up requests, foreign origins. */
export function authLimitTests(): void {
  // Better Auth's own email check has no length limit, and the email is copied into every OAuth state row.
  authIt("sign-up refuses an email over 254 characters (422) and accepts 254", async () => {
    const email = (length: number) => `${randomBytes(4).toString("hex")}${"a".repeat(length - 20)}@example.com`;
    const body = (address: string) => ({ name: "Long", email: address, password: "correct horse battery staple" });
    const headers = { "x-forwarded-for": "198.18.5.1" };
    const long = await authPost(base, "sign-up/email", body(email(255)), headers);
    expect(long.status, await long.clone().text()).toBe(422);
    expect(await long.text()).toContain("email is longer than 254 characters");
    const exact = await authPost(base, "sign-up/email", body(email(254)), headers);
    expect(exact.status, await exact.clone().text()).toBe(200);
  });

  // Better Auth logs a refused callbackURL in full before any hook: bodies over 16 KB never reach it. No login needed.
  authIt(
    "auth requests with a body over 16 KB are refused (413), chunked or not, before Better Auth sees them",
    async () => {
      const big = JSON.stringify({ callbackURL: `/${"a".repeat(20_000)}` });
      const headers = { "content-type": "application/json", origin: base, "x-forwarded-for": "198.18.5.2" };
      const fixed = await fetch(`${base}/api/auth/sign-out`, { method: "POST", headers, body: big });
      expect(fixed.status, await fixed.clone().text()).toBe(413);
      // No Content-Length: the body arrives in chunks and is counted as it comes.
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(big));
          controller.close();
        },
      });
      const chunked = await fetch(`${base}/api/auth/sign-out`, {
        method: "POST",
        headers,
        body: stream,
        duplex: "half",
      } as RequestInit);
      expect(chunked.status, await chunked.clone().text()).toBe(413);
      // An ordinary request still goes through (no session: Better Auth answers itself).
      const small = await fetch(`${base}/api/auth/sign-out`, { method: "POST", headers, body: "{}" });
      expect(small.status).not.toBe(413);
    },
  );

  // Every sign-in stores the User-Agent header in its session row, and expired sessions are never deleted.
  authIt("a session keeps at most 512 characters of the User-Agent", async () => {
    const email = `forge-${randomBytes(4).toString("hex")}@example.com`;
    const userAgent = `Forge/${"u".repeat(15_000)}`;
    // The session is created when the emailed link is opened: that request carries the User-Agent.
    await signUpVerified(email, { "x-forwarded-for": "198.18.5.3", "user-agent": userAgent }, "Agent");
    const stored = sqlScalar(
      `select length(s.user_agent) from session s join "user" u on u.id = s.user_id where u.email = '${email}'`,
    );
    expect(Number(stored)).toBe(512);
  });

  // Starting an OAuth flow stores the request in a verification row for 10 minutes, with no account needed.
  authIt("starting OAuth refuses additionalData and an oversized body (422) and stores nothing for them", async () => {
    const before = Number(sqlScalar("select count(*) from verification"));
    const refused: Record<string, unknown>[] = [
      { provider: "github", callbackURL: "/", additionalData: { note: "x" } },
      { provider: "github", callbackURL: `/${"a".repeat(5000)}` },
      { provider: "github", callbackURL: "/", scopes: Array.from({ length: 500 }, (_, i) => `scope-${i}`) },
    ];
    for (const [i, body] of refused.entries()) {
      const response = await authPost(base, "sign-in/social", body, { "x-forwarded-for": `198.18.4.${1 + i}` });
      expect(response.status, await response.clone().text()).toBe(422);
    }
    expect(Number(sqlScalar("select count(*) from verification"))).toBe(before);
    // What the app's own pages send still starts the flow (and stores its state).
    const ok = await authPost(
      base,
      "sign-in/social",
      { provider: "github", callbackURL: "/" },
      { "x-forwarded-for": "198.18.4.9" },
    );
    expect(ok.status, await ok.clone().text()).toBe(200);
    expect(Number(sqlScalar("select count(*) from verification"))).toBe(before + 1);
  });

  authIt("rate limiting blocks a burst of sign-ins and keeps its counters in the database (rate_limit)", async () => {
    // A client IP of its own (the local .env names x-forwarded-for), so earlier tests don't share its counter.
    const ip = `203.0.113.${1 + ((randomBytes(1)[0] ?? 0) % 254)}`;
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 5; attempt++) {
      const response = await authPost(
        base,
        "sign-in/email",
        { email: "nobody@example.com", password: "not the password" },
        { "x-forwarded-for": ip },
      );
      statuses.push(response.status);
    }
    // Better Auth allows 3 sign-in attempts per 10 seconds per IP.
    expect(statuses).toContain(429);
    expect(Number(sqlScalar("select count(*) from rate_limit"))).toBeGreaterThan(0);
  });

  // drizzle-kit migrate and the app run as `app`: it owns the database and its tables, and is no superuser.
  it.runIf(config.database === "postgres-drizzle")("the app connects to Postgres as a role without superuser", () => {
    expect(sqlScalar("select rolsuper from pg_roles where rolname = 'app'")).toBe("f");
    expect(sqlScalar("select datdba::regrole::text from pg_database where datname = 'app'")).toBe("app");
    if (hasAuth) expect(sqlScalar("select tableowner from pg_tables where tablename = 'user'")).toBe("app");
  });

  // Better Auth's limiter runs before routing: without the path rule, each made-up path wrote a counter row.
  authIt("a request to an unknown /api/auth path writes no rate-limit counter", async () => {
    const before = Number(sqlScalar("select count(*) from rate_limit"));
    for (let i = 0; i < 3; i++) {
      const response = await authPost(
        base,
        `forge-nope-${randomBytes(4).toString("hex")}`,
        {},
        {
          "x-forwarded-for": `198.18.0.${1 + i}`,
        },
      );
      expect(response.status).toBe(404);
    }
    expect(Number(sqlScalar("select count(*) from rate_limit"))).toBe(before);
  });

  // Path parameters: a counter row per made-up value. The reset link's token is never counted, a callback only for
  // a provider that is turned on (GitHub here; Google is off).
  authIt("made-up OAuth callbacks and reset-link tokens write no rate-limit counter", async () => {
    const before = Number(sqlScalar("select count(*) from rate_limit"));
    const random = () => randomBytes(6).toString("hex");
    // Each reached Better Auth (its redirects, not Next's 404): no row because of the rule, not because of routing.
    const requests: [string, number][] = [
      [`callback/${random()}`, 302],
      ["callback/google", 302],
      [`reset-password/${random()}?callbackURL=/`, 302],
    ];
    for (const [i, [path, status]] of requests.entries()) {
      const response = await fetch(`${base}/api/auth/${path}`, {
        redirect: "manual",
        headers: { "x-forwarded-for": `198.18.2.${1 + i}` },
      });
      expect(response.status, path).toBe(status);
    }
    expect(Number(sqlScalar("select count(*) from rate_limit"))).toBe(before);
    // The callback of the provider that is on is still limited.
    const github = await fetch(`${base}/api/auth/callback/github`, {
      redirect: "manual",
      headers: { "x-forwarded-for": "198.18.2.9" },
    });
    expect(github.status).toBe(302);
    expect(Number(sqlScalar("select count(*) from rate_limit"))).toBe(before + 1);
  });

  authIt("sign-up refuses a name over 100 characters (422) and accepts 100", async () => {
    const body = (name: string) => ({
      name,
      email: `forge-${randomBytes(4).toString("hex")}@example.com`,
      password: "correct horse battery staple",
    });
    const headers = { "x-forwarded-for": "198.18.1.1" };
    const long = await authPost(base, "sign-up/email", body("n".repeat(101)), headers);
    expect(long.status, await long.clone().text()).toBe(422);
    expect(await long.text()).toContain("name is longer than 100 characters");
    const exact = await authPost(base, "sign-up/email", body("n".repeat(100)), headers);
    expect(exact.status, await exact.clone().text()).toBe(200);
  });

  authIt("production trusts only BETTER_AUTH_URL: a localhost origin on another port is refused", async () => {
    const response = await authPost(
      base,
      "sign-up/email",
      {
        name: "Forge Test",
        email: `forge-${randomBytes(4).toString("hex")}@example.com`,
        password: "long password 1",
      },
      { origin: "http://localhost:3101", "x-forwarded-for": "203.0.113.250" },
    );
    expect(response.status).toBe(403);
    expect(await response.text()).toContain("Invalid origin");
  });
}
