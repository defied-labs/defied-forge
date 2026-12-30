import { afterEach, describe, expect, it, vi } from "vitest";
import { type AuthApp, startAuthApp } from "./auth-harness/app.ts";

/** What the generated app mails, and when it must not: email floods, and production without an email provider. */
const PASSWORD = "correct horse battery";
const OWNER = "owner@example.com";
const DEPLOYED = {
  NODE_ENV: "production",
  BETTER_AUTH_URL: "https://app.example.com",
  AUTH_IP_HEADER: "x-real-ip",
};

let app: AuthApp;
afterEach(async () => {
  vi.useRealTimers();
  await app.close();
});

const from = (ip: string) => ({ "x-forwarded-for": ip, "x-real-ip": ip });
const signUp = (email: string, ip = "198.18.0.1") =>
  app.post("sign-up/email", { name: "N", email, password: PASSWORD }, from(ip));
const askReset = (email: string, ip = "198.18.0.2") => app.post("request-password-reset", { email }, from(ip));
const mailed = (subject: RegExp) => app.mails.filter((mail) => subject.test(mail.split("\n")[0] ?? "")).length;

describe("a flood of sign-ups (red team, 26/12)", () => {
  // One budget for all emails let anyone stop every password reset with 30 sign-ups.
  it("uses up the verification emails, never the password resets", async () => {
    app = await startAuthApp();
    await signUp(OWNER);
    // As after 30 emails in 10 minutes (email-limits.test.ts counts them one by one).
    await app.sql("update rate_limit set count = 30 where key like 'email-cap:total%'");
    await signUp("flood@example.com");
    expect(mailed(/Verify your email/)).toBe(1);
    await askReset(OWNER);
    expect(mailed(/password/i)).toBe(1);
  });

  it("in production one client can sign up 5 times in 10 minutes; another isn't affected", async () => {
    app = await startAuthApp({ NODE_ENV: "production" });
    const start = Date.now();
    const statuses: number[] = [];
    for (let index = 0; index < 7; index++) {
      // 11 seconds apart: Better Auth's own limit (3 in 10 seconds) lets them all through.
      vi.useFakeTimers({ toFake: ["Date"], now: start + index * 11_000 });
      statuses.push((await signUp(`one-${index}@example.com`)).status);
    }
    expect(statuses).toEqual([200, 200, 200, 200, 200, 429, 429]);
    expect((await signUp("two@example.com", "198.18.0.9")).status).toBe(200);
    // 10 minutes from the last one let through.
    vi.useFakeTimers({ toFake: ["Date"], now: start + 44_000 + 595_000 });
    expect((await signUp("early@example.com")).status).toBe(429);
    vi.useFakeTimers({ toFake: ["Date"], now: start + 44_000 + 605_000 });
    expect((await signUp("later@example.com")).status).toBe(200);
  });
});

describe("production without RESEND_API_KEY", () => {
  it("a deployed app writes no link to its log, says why, and answers as usual", async () => {
    app = await startAuthApp(DEPLOYED);
    expect((await signUp(OWNER)).status).toBe(200);
    expect((await app.post("send-verification-email", { email: OWNER }, from("198.18.0.3"))).status).toBe(200);
    expect((await askReset(OWNER)).status).toBe(200);
    expect(app.mails).toEqual([]);
    const log = app.problems.join("\n");
    expect(log).not.toMatch(/verify=|reset-password\/|token/);
    expect(log.match(/Email not sent: set RESEND_API_KEY and EMAIL_FROM/g)).toHaveLength(3);
  });

  it("on this machine (BETTER_AUTH_URL on localhost) the links are printed", async () => {
    app = await startAuthApp({ NODE_ENV: "production" });
    await signUp(OWNER);
    await askReset(OWNER);
    expect(app.mails.join("\n")).toMatch(/\/sign-in\?verify=[\s\S]*\/reset-password\//);
  });
});
