import { describe, expect, it } from "vitest";
// The generated app's own module (copied verbatim into every auth project), tested as it ships.
import { SIGN_IN_NOTICE, signInNotice } from "../templates/auth-better-auth/src/lib/sign-in-notice";

describe("what the sign-in page says about how you got there (generated src/lib/sign-in-notice.ts)", () => {
  it.each([
    ["an ordinary visit", {}, undefined],
    ["verified", { verified: "1" }, "verified"],
    ["an expired link", { verified: "1", error: "TOKEN_EXPIRED" }, "expired"],
    ["a tampered link", { verified: "1", error: "INVALID_TOKEN" }, "invalid"],
    ["a deleted account", { verified: "1", error: "USER_NOT_FOUND" }, "invalid"],
    ["an error Better Auth adds later", { verified: "1", error: "SOMETHING_NEW" }, "invalid"],
    ["an empty error", { verified: "1", error: "" }, "invalid"],
    ["a repeated error", { verified: "1", error: ["TOKEN_EXPIRED", "x"] }, "invalid"],
    ["an error without verified=1 (not from a verification link)", { error: "TOKEN_EXPIRED" }, undefined],
    ["another value of verified", { verified: "0" }, undefined],
    ["a repeated verified", { verified: ["1", "1"] }, undefined],
    ["a changed password", { reset: "1" }, "password-changed"],
    ["another value of reset", { reset: "yes" }, undefined],
  ])("%s: %j", (_name, query, expected) => {
    expect(signInNotice(query)).toBe(expected);
  });

  it("has a different message for each, and only a failed link offers a new one", () => {
    expect(new Set(Object.values(SIGN_IN_NOTICE)).size).toBe(4);
    expect(SIGN_IN_NOTICE.verified).not.toMatch(/new (one|link)/);
    expect(SIGN_IN_NOTICE.expired).toMatch(/expired.*new one/);
    expect(SIGN_IN_NOTICE.invalid).toMatch(/isn't valid.*new one/);
    expect(SIGN_IN_NOTICE["password-changed"]).toMatch(/password is changed.*signed out/);
  });
});
