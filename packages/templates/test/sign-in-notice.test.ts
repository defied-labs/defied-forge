import { describe, expect, it } from "vitest";
// The generated app's own module (copied verbatim into every auth project), tested as it ships.
import { SIGN_IN_NOTICE, signInNotice } from "../templates/auth-better-auth/src/lib/sign-in-notice";

describe("what the sign-in page says about how you got there (generated src/lib/sign-in-notice.ts)", () => {
  it.each([
    ["an ordinary visit", {}, false, undefined],
    ["a working link", { verify: "token" }, true, "verify"],
    ["an expired or made-up link", { verify: "token" }, false, "link-failed"],
    ["an empty token", { verify: "" }, false, "link-failed"],
    ["a repeated token", { verify: ["a", "b"] }, false, "link-failed"],
    ["Better Auth's own error parameter alone", { error: "TOKEN_EXPIRED" }, false, undefined],
    ["a changed password", { reset: "1" }, false, "password-changed"],
    ["another value of reset", { reset: "yes" }, false, undefined],
  ])("%s: %j", (_name, query, linkWorks, expected) => {
    expect(signInNotice(query, linkWorks)).toBe(expected);
  });

  it("has a different message for each, and only a failed link offers a new one", () => {
    expect(new Set(Object.values(SIGN_IN_NOTICE)).size).toBe(3);
    // Never "verified": the link alone doesn't. And a way on for someone whose address another person registered.
    expect(SIGN_IN_NOTICE.verify).toMatch(/^Sign in to verify your email\..*Forgot your password\?/);
    expect(SIGN_IN_NOTICE["link-failed"]).toMatch(/expired or isn't valid.*new one.*24 hours.*sign up again/);
    expect(SIGN_IN_NOTICE["password-changed"]).toMatch(/password is changed.*signed out/);
  });
});
