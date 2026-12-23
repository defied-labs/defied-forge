import { describe, expect, it } from "vitest";
// The generated app's own module (copied verbatim into every auth project), tested as it ships.
import { cappedProfile, PROFILE_LIMITS, withoutIdToken } from "../templates/auth-better-auth/src/lib/auth-hooks";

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
