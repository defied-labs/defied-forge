import { afterEach, describe, expect, it, vi } from "vitest";
// The generated app's own module (copied verbatim into every auth project), tested as it ships.
import { devBaseURL, devOAuthNotice } from "../templates/auth-better-auth/src/lib/auth-env";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("devBaseURL (generated src/lib/auth-env.ts): OAuth callbacks in development", () => {
  it.each([
    // The dev server's port wins over what the CLI writes in .env (`dev --port 3101`, or 3000 taken).
    [{ PORT: "3101", BETTER_AUTH_URL: "http://localhost:3000" }, "http://localhost:3101"],
    [{ PORT: "3101", BETTER_AUTH_URL: "http://localhost:3000/" }, "http://localhost:3101"],
    [{ PORT: "3101", BETTER_AUTH_URL: "http://LOCALHOST:3000" }, "http://localhost:3101"],
    [{ PORT: "3101", BETTER_AUTH_URL: "http://127.0.0.1:3000" }, "http://127.0.0.1:3101"],
    [{ PORT: "3000", BETTER_AUTH_URL: "http://localhost:3000" }, "http://localhost:3000"],
    [{ PORT: "3101" }, "http://localhost:3101"],
    [{ PORT: "3101", BETTER_AUTH_URL: "" }, "http://localhost:3101"],
    // A value someone changed stays as written: they know where the browser reaches the app (port forwarding,
    // docker -p 8080:3000, a TLS proxy on https://localhost). assertAuthEnv refuses the public ones under next dev.
    [{ PORT: "3101", BETTER_AUTH_URL: "http://localhost:8080" }, undefined],
    [{ PORT: "3101", BETTER_AUTH_URL: "https://localhost:3000" }, undefined],
    [{ PORT: "3101", BETTER_AUTH_URL: "https://localhost" }, undefined],
    [{ PORT: "3101", BETTER_AUTH_URL: "http://localhost:3000/api/auth" }, undefined],
    [{ PORT: "3101", BETTER_AUTH_URL: "http://admin:secret@localhost:3000" }, undefined],
    [{ PORT: "3101", BETTER_AUTH_URL: "https://xyz.ngrok.app" }, undefined],
    [{ PORT: "3101", BETTER_AUTH_URL: "http://localhost.evil.example:3000" }, undefined],
    [{ PORT: "3101", BETTER_AUTH_URL: "not a url" }, undefined],
    // Better Auth's other base-URL variables count as set too.
    [{ PORT: "3101", NEXT_PUBLIC_BETTER_AUTH_URL: "https://xyz.ngrok.app" }, undefined],
    [{ PORT: "3101", BETTER_AUTH_URL: "", BASE_URL: "https://xyz.ngrok.app" }, undefined],
    // No PORT (not started by Next): Better Auth reads BETTER_AUTH_URL itself.
    [{ BETTER_AUTH_URL: "http://localhost:3000" }, undefined],
  ])("%o -> %s", (env, expected) => {
    expect(devBaseURL(env)).toBe(expected);
  });

  it("is off in production builds: BETTER_AUTH_URL only, whatever port the server runs on", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(devBaseURL({ PORT: "3101", BETTER_AUTH_URL: "http://localhost:3000" })).toBeUndefined();
    expect(devOAuthNotice(["github"], { PORT: "3101", BETTER_AUTH_URL: "http://localhost:3000" })).toBeUndefined();
  });
});

describe("devOAuthNotice: the callback URLs to register when the dev server moved", () => {
  it("lists each configured provider's callback on the dev port", () => {
    const notice = devOAuthNotice(["github", "google"], { PORT: "3101", BETTER_AUTH_URL: "http://localhost:3000" });
    expect(notice).toContain("http://localhost:3101/api/auth/callback/github");
    expect(notice).toContain("http://localhost:3101/api/auth/callback/google");
    expect(notice).toContain("http://localhost:3000");
  });

  it("says BETTER_AUTH_URL is not set when it is empty", () => {
    const notice = devOAuthNotice(["github"], { PORT: "3101", BETTER_AUTH_URL: "" });
    expect(notice).toContain("BETTER_AUTH_URL (not set)");
    expect(notice).toContain("http://localhost:3101/api/auth/callback/github");
  });

  it.each([
    [["github"], { PORT: "3000", BETTER_AUTH_URL: "http://localhost:3000/" }],
    // Changed values stay as written, so there is nothing to say (and credentials in the URL never reach the log).
    [["github"], { PORT: "3101", BETTER_AUTH_URL: "http://admin:secret@localhost:3000" }],
    [["github"], { PORT: "3101", BETTER_AUTH_URL: "http://localhost:3000/api/auth" }],
    [[], { PORT: "3101", BETTER_AUTH_URL: "http://localhost:3000" }],
    [["github"], { PORT: "3101", BETTER_AUTH_URL: "https://xyz.ngrok.app" }],
  ])("says nothing for %o %o (same port, a changed value, no provider, or a tunnel)", (providers, env) => {
    expect(devOAuthNotice(providers, env)).toBeUndefined();
  });
});
