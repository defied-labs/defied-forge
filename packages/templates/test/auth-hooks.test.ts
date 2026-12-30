import { describe, expect, it } from "vitest";
// The generated app's own module (copied verbatim into every auth project), tested as it ships.
import {
  cappedProfile,
  cappedSession,
  OAUTH_START_MAX_BODY,
  oauthStartProblem,
  PROFILE_LIMITS,
  profileProblem,
  USER_AGENT_MAX,
  withoutIdToken,
} from "../templates/auth-better-auth/src/lib/auth-hooks";

/**
 * Better Auth's databaseHooks: a `before` hook returns `{ data }`, merged over the row it is about to write. Every
 * update hook gets the original data and their results are merged in order, so a hook must return only what it
 * changes: returning the whole input would put back what an earlier hook (a plugin's) removed or rewrote.
 */
describe("withoutIdToken (account rows)", () => {
  it("returns only idToken: null, whatever the row holds", () => {
    const account = { providerId: "google", accountId: "1", idToken: "eyJ.a.b", accessToken: "enc" };
    expect(withoutIdToken(account)).toEqual({ data: { idToken: null } });
    expect(account.idToken).toBe("eyJ.a.b");
  });

  it("clears it on any update too", () => {
    expect(withoutIdToken({ accessToken: "new" })).toEqual({ data: { idToken: null } });
  });
});

describe("cappedProfile (user rows)", () => {
  it("changes nothing within the limits (and returns nothing to merge)", () => {
    const user = { name: "n".repeat(PROFILE_LIMITS.name), image: `https://x/${"i".repeat(2000)}`, email: "a@b.c" };
    expect(cappedProfile(user)).toEqual({ data: {} });
  });

  it("returns only the fields it changes, never the rest of the input", () => {
    const { data } = cappedProfile({ name: "n".repeat(500), phoneNumber: "+15550001234" });
    expect(data).toEqual({ name: "n".repeat(PROFILE_LIMITS.name) });
  });

  it("never splits a character made of two UTF-16 units", () => {
    const { data } = cappedProfile({ name: `${"n".repeat(PROFILE_LIMITS.name - 1)}😀tail` });
    expect(data).toEqual({ name: "n".repeat(PROFILE_LIMITS.name - 1) });
  });

  it("drops an image URL over the limit (a cut URL is a broken one)", () => {
    expect(cappedProfile({ image: `https://x/${"i".repeat(PROFILE_LIMITS.image)}` })).toEqual({
      data: { image: null },
    });
  });

  it("leaves the input untouched", () => {
    const long = { name: "n".repeat(200) };
    cappedProfile(long);
    expect(long.name).toHaveLength(200);
  });
});

/**
 * Starting an OAuth flow stores the request (callback URLs, scopes, additionalData) in a verification row for 10
 * minutes. /sign-in/social needs no account: without limits, one 20 MB request is 20 MB of database per IP.
 */
describe("oauthStartProblem (/sign-in/social, /link-social)", () => {
  it.each(["/sign-in/social", "/link-social"])("refuses additionalData on %s (the app never sends it)", (path) => {
    expect(oauthStartProblem(path, { provider: "github", additionalData: {} })).toMatch(/additionalData/);
  });

  it.each(["/sign-in/social", "/link-social"])("refuses a body over the limit on %s", (path) => {
    const callbackURL = `/${"a".repeat(OAUTH_START_MAX_BODY)}`;
    expect(oauthStartProblem(path, { provider: "github", callbackURL })).toMatch(/too large/);
    const scopes = Array.from({ length: 1000 }, (_, i) => `scope-${i}`);
    expect(oauthStartProblem(path, { provider: "github", scopes })).toMatch(/too large/);
  });

  it("counts bytes, not characters (a non-ASCII callback URL is three times larger stored)", () => {
    const callbackURL = `/${"€".repeat(2000)}`; // 2001 characters, 6001 bytes
    expect(oauthStartProblem("/sign-in/social", { provider: "github", callbackURL })).toMatch(/too large/);
  });

  it("refuses, never throws on, a body nested too deep to measure", () => {
    let nested: unknown = [];
    for (let i = 0; i < 20_000; i++) nested = [nested];
    expect(oauthStartProblem("/sign-in/social", { provider: "github", x: nested })).toMatch(/too large/);
  });

  it("accepts what the app's own pages send", () => {
    const body = { provider: "google", callbackURL: "/", errorCallbackURL: "/sign-in", newUserCallbackURL: "/" };
    expect(oauthStartProblem("/sign-in/social", body)).toBeUndefined();
  });

  it("leaves every other endpoint alone", () => {
    expect(oauthStartProblem("/sign-up/email", { additionalData: {}, name: "x".repeat(10_000) })).toBeUndefined();
  });

  it("handles a missing body", () => {
    expect(oauthStartProblem("/sign-in/social", undefined)).toBeUndefined();
  });
});

/** Sign-up and profile updates store these fields as sent: refused above the limits (422), before anything is written. */
describe("profileProblem (/sign-up/email, /update-user)", () => {
  const email = (length: number) => `${"a".repeat(length - "@example.com".length)}@example.com`;

  it("accepts an email of 254 characters (the longest a mail server takes) and refuses 255", () => {
    expect(profileProblem("/sign-up/email", { email: email(254), name: "n" })).toBeUndefined();
    expect(profileProblem("/sign-up/email", { email: email(255), name: "n" })).toMatch(/email is longer than 254/);
  });

  it("refuses a name or image over the limit on sign-up and on profile updates", () => {
    expect(profileProblem("/sign-up/email", { name: "n".repeat(101) })).toMatch(/name is longer than 100/);
    expect(profileProblem("/update-user", { image: "i".repeat(2049) })).toMatch(/image is longer than 2048/);
    expect(profileProblem("/update-user", { name: "n".repeat(100) })).toBeUndefined();
  });

  // Better Auth checks no type on /update-user: an object or a number reached the database (a 500, or stored as text).
  it("refuses a name or image that isn't text; an image can be null (removed), a name can't", () => {
    for (const path of ["/sign-up/email", "/update-user"])
      for (const value of [42, true, { a: 1 }, ["n"]]) {
        expect(profileProblem(path, { name: value })).toBe("name must be text.");
        expect(profileProblem(path, { image: value })).toBe("image must be text.");
      }
    expect(profileProblem("/update-user", { name: null })).toBe("name must be text.");
    expect(profileProblem("/update-user", { image: null })).toBeUndefined();
    expect(profileProblem("/update-user", { name: "Ada", image: "https://x/a.png" })).toBeUndefined();
    expect(profileProblem("/update-user", {})).toBeUndefined();
  });

  it("leaves every other endpoint alone", () => {
    expect(profileProblem("/sign-in/email", { email: email(5000) })).toBeUndefined();
  });
});

/** Every sign-in and sign-up stores the User-Agent header in its session row, and expired rows are never deleted. */
describe("cappedSession (session rows)", () => {
  it("cuts a long User-Agent and returns only that change", () => {
    expect(cappedSession({ userAgent: "u".repeat(15_000), token: "t" })).toEqual({
      data: { userAgent: "u".repeat(USER_AGENT_MAX) },
    });
  });

  it("changes nothing for a real browser's User-Agent or none", () => {
    const firefox = "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0";
    expect(cappedSession({ userAgent: firefox })).toEqual({ data: {} });
    expect(cappedSession({ userAgent: null })).toEqual({ data: {} });
  });
});

describe("the OAuth body limit, at its edge", () => {
  it("accepts 4096 bytes and refuses 4097", () => {
    const empty = JSON.stringify({ provider: "github", callbackURL: "" }).length;
    const body = (bytes: number) => ({ provider: "github", callbackURL: "a".repeat(bytes - empty) });
    expect(oauthStartProblem("/sign-in/social", body(4096))).toBeUndefined();
    expect(oauthStartProblem("/sign-in/social", body(4097))).toMatch(/too large/);
  });
});
