import { describe, expect, it } from "vitest";
// The generated app's own module (copied verbatim into every auth project), tested as it ships.
import {
  VERIFICATION_NOTICE,
  verificationResult,
} from "../templates/auth-better-auth/src/lib/email/verification-result";

describe("where a verification link lands (generated src/lib/email/verification-result.ts)", () => {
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
  ])("%s: %j", (_name, query, expected) => {
    expect(verificationResult(query)).toBe(expected);
  });

  it("has a different message for each result, and only the failures offer a new link", () => {
    expect(new Set(Object.values(VERIFICATION_NOTICE)).size).toBe(3);
    expect(VERIFICATION_NOTICE.verified).not.toMatch(/new (one|link)/);
    expect(VERIFICATION_NOTICE.expired).toMatch(/expired.*new one/);
    expect(VERIFICATION_NOTICE.invalid).toMatch(/isn't valid.*new one/);
  });
});
