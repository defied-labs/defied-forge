import { signJWT } from "better-auth/crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type AuthApp, SECRET, startAuthApp } from "./auth-harness/app.ts";
import { signInWithGitHub, stubGitHub } from "./auth-harness/github.ts";

/**
 * Pre-account-takeover (red team, 26/12): someone registers your address with a password of their own, you open the
 * verification link you were waiting for, and the account they can sign in to is verified, yours by name only.
 */
const INTRUDER = "intruder password";
const OWNER = "owner password";
const EMAIL = "owner@example.com";
const HOUR = 60 * 60_000;

let app: AuthApp;
beforeEach(async () => {
  app = await startAuthApp({ GITHUB_CLIENT_ID: "id", GITHUB_CLIENT_SECRET: "secret" });
});
afterEach(async () => {
  vi.unstubAllGlobals();
  await app.close();
});

const signUp = (password: string, email = EMAIL) => app.post("sign-up/email", { name: "N", email, password });
const signIn = (password: string, token?: string, email = EMAIL) =>
  app.post("sign-in/email", { email, password }, token === undefined ? {} : { "x-verification-token": token });
const mailsTo = (email = EMAIL) => app.mails.filter((mail) => mail.startsWith(`Email to ${email} `));
const users = async () =>
  (await app.sql("select email, email_verified as verified from user order by email")) as object[];
const isVerified = async (email = EMAIL) =>
  (await app.sql("select email_verified as v from user where email = ?", [email]))[0]?.v === 1;

/** The link in the last email to `email`. */
function lastLink(email = EMAIL): URL {
  const [link] = /http:\S+/.exec(mailsTo(email).at(-1) ?? "") ?? [];
  if (!link) throw new Error(`No link was mailed to ${email}`);
  return new URL(link);
}
const lastToken = (email = EMAIL) => lastLink(email).searchParams.get("verify") ?? "";

/** Makes the account `hours` old. */
const age = (hours: number, email = EMAIL) =>
  app.sql("update user set created_at = ? where email = ?", [Date.now() - hours * HOUR, email]);

describe("verifying an email takes the link and the account's password", () => {
  it("the link leads to the sign-in page, and its token with the password verifies and signs in", async () => {
    await signUp(OWNER);
    expect(`${lastLink().origin}${lastLink().pathname}`).toBe("http://localhost:3000/sign-in");
    expect((await signIn(OWNER)).status).toBe(403);
    const signedIn = await signIn(OWNER, lastToken());
    expect(signedIn.status).toBe(200);
    expect(signedIn.headers.get("set-cookie")).toContain("session_token=");
    expect(await isVerified()).toBe(true);
    expect((await signIn(OWNER)).status).toBe(200);
  });

  it("the token alone verifies nothing: Better Auth's own endpoint for it is off", async () => {
    await signUp(OWNER);
    const opened = await app.get(`/api/auth/verify-email?token=${lastToken()}`);
    expect(opened.status).toBe(404);
    expect(await isVerified()).toBe(false);
  });

  it("an account someone else registered isn't verified by its owner's link, nor by the intruder's password", async () => {
    await signUp(INTRUDER);
    await signUp(OWNER);
    await app.post("send-verification-email", { email: EMAIL });
    expect(mailsTo()).toHaveLength(2);
    expect((await signIn(OWNER, lastToken())).status).toBe(401);
    expect((await signIn(INTRUDER)).status).toBe(403);
    expect(await isVerified()).toBe(false);
  });

  it("the owner takes it back with a password reset", async () => {
    await signUp(INTRUDER);
    await app.post("request-password-reset", { email: EMAIL, redirectTo: "/reset-password" });
    const landed = await app.get(lastLink().href);
    const token = new URL(landed.headers.get("location") ?? "", "http://localhost:3000").searchParams.get("token");
    expect((await app.post("reset-password", { newPassword: OWNER, token })).status).toBe(200);
    expect((await signIn(OWNER)).status).toBe(200);
    expect((await signIn(INTRUDER)).status).toBe(401);
  });

  it("refuses a tampered, foreign or expired token", async () => {
    await signUp(OWNER);
    const token = lastToken();
    await signUp(INTRUDER, "intruder@example.com");
    const foreign = lastToken("intruder@example.com");
    for (const bad of ["", "made-up", `x${token.slice(1)}`, foreign]) {
      expect((await signIn(OWNER, bad)).status, bad).toBe(403);
    }
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + HOUR + 1_000 });
    try {
      expect((await signIn(OWNER, token)).status).toBe(403);
    } finally {
      vi.useRealTimers();
    }
    expect(await isVerified()).toBe(false);
  });

  it("refuses another account's link even when both have the same password, and a token for changing an address", async () => {
    await signUp(OWNER);
    const id = (await app.sql("select id from user"))[0]?.id;
    await signUp(OWNER, "other@example.com");
    expect((await signIn(OWNER, lastToken("other@example.com"))).status).toBe(403);
    expect(await isVerified("other@example.com")).toBe(false);
    const change = await signJWT({ email: EMAIL, userId: id, updateTo: "new@example.com" }, SECRET, 3600);
    expect((await signIn(OWNER, change)).status).toBe(403);
    expect((await signIn(OWNER, await signJWT({ email: EMAIL, userId: id }, SECRET, 3600))).status).toBe(200);
  });

  it("the sign-in page takes a link only while its account exists", async () => {
    await signUp(OWNER);
    const token = lastToken();
    expect(await app.workingLinkToken(token)).toBe(token);
    for (const bad of [undefined, "", "made-up", [token, token]]) {
      expect(await app.workingLinkToken(bad), String(bad)).toBeUndefined();
    }
    await app.sql("delete from user");
    expect(await app.workingLinkToken(token)).toBeUndefined();
  });

  it("refuses the link of an account that was deleted and registered again", async () => {
    await signUp(OWNER);
    const old = lastToken();
    await app.sql("delete from user");
    await signUp(INTRUDER);
    expect((await signIn(INTRUDER, old)).status).toBe(403);
    expect((await signIn(INTRUDER, lastToken())).status).toBe(200);
  });
});

// Red team, 30/12: such an account stayed attached to the address, and its GitHub sign-in outlived the owner's reset.
describe("a GitHub account whose email GitHub hasn't verified", () => {
  it("gets no account here, so the address stays free for its owner", async () => {
    stubGitHub({ email: EMAIL, verified: false });
    const refused = await signInWithGitHub(app);
    expect(refused.headers.get("location")).toMatch(/error=email_not_verified/);
    expect(refused.headers.get("set-cookie") ?? "").not.toContain("session_token=");
    expect(await users()).toEqual([]);
    await signUp(OWNER);
    expect((await signIn(OWNER, lastToken())).status).toBe(200);
  });

  it("still signs in to the account it already has", async () => {
    stubGitHub({ email: EMAIL });
    await signInWithGitHub(app);
    stubGitHub({ email: EMAIL, verified: false });
    expect((await signInWithGitHub(app)).headers.get("location")).toBe("/");
  });
});

describe("an account nobody verified is deleted after 24 hours", () => {
  it("its address can sign up again: a new account, with a link and password of its own", async () => {
    await signUp(INTRUDER);
    await age(24);
    await signUp(OWNER);
    expect(mailsTo()).toHaveLength(2);
    expect((await signIn(INTRUDER, lastToken())).status).toBe(401);
    expect((await signIn(OWNER, lastToken())).status).toBe(200);
  });

  it("GitHub creates its owner's account instead of being refused", async () => {
    stubGitHub({ email: EMAIL });
    await signUp(INTRUDER);
    await age(23);
    expect((await signInWithGitHub(app)).headers.get("location")).toMatch(/error=/);
    await age(24);
    const landed = await signInWithGitHub(app);
    expect(landed.headers.get("location")).toBe("/");
    expect(landed.headers.get("set-cookie")).toContain("session_token=");
    expect(await app.sql("select provider_id as p from account")).toMatchObject([{ p: "github" }]);
    expect((await signIn(INTRUDER)).status).toBe(401);
  });

  it.each([
    ["sign-in", () => signIn(INTRUDER)],
    ["a password reset request", () => app.post("request-password-reset", { email: "OWNER@example.com" })],
  ])("%s for its address deletes it, with its password and links", async (_label, act) => {
    await signUp(INTRUDER);
    await app.post("request-password-reset", { email: EMAIL });
    await age(24);
    await act();
    expect(await users()).toEqual([]);
    expect(await app.sql("select id from account")).toEqual([]);
    expect(await app.sql("select id from verification")).toEqual([]);
  });

  it("asking for a new link deletes it too, and mails nothing", async () => {
    await signUp(INTRUDER);
    await age(24);
    await app.post("send-verification-email", { email: EMAIL });
    expect(mailsTo()).toHaveLength(1);
    expect(await users()).toEqual([]);
  });

  it("a link asked for just before still works just after: its owner is there", async () => {
    await signUp(OWNER);
    await age(24.2);
    expect((await signIn(OWNER, lastToken())).status).toBe(200);
  });

  // An app's own table without onDelete: "cascade": that account can't be deleted, the others and the request can.
  it("one that can't be deleted is logged, and stops neither the request nor the others", async () => {
    await app.sql("create table profile (user_id text not null references user(id))");
    await signUp(OWNER, "stuck@example.com");
    await app.sql("insert into profile select id from user");
    await signUp(OWNER);
    await app.sql("update user set created_at = 0");
    expect((await signUp(OWNER, "stuck@example.com")).status).toBe(200);
    expect(await users()).toMatchObject([{ email: "stuck@example.com" }]);
    expect(app.problems.join("\n")).toContain("not deleted");
  });

  it("keeps it for 24 hours", async () => {
    await signUp(OWNER);
    await age(23.9);
    await signUp(INTRUDER);
    expect((await signIn(OWNER, lastToken())).status).toBe(200);
  });

  it("any sign-up also deletes other expired accounts, a few at a time", async () => {
    for (let index = 0; index < 25; index++) {
      await app.sql(
        "insert into user (id, name, email, email_verified, created_at, updated_at) values (?, 'n', ?, 0, ?, 0)",
        [`u${index}`, `old-${index}@example.com`, Date.now() - 48 * HOUR],
      );
      await app.sql(
        "insert into account (id, account_id, provider_id, user_id, created_at, updated_at) values (?, ?, 'credential', ?, 0, 0)",
        [`a${index}`, `u${index}`, `u${index}`],
      );
    }
    await signUp(OWNER, "first@example.com");
    expect(await users()).toHaveLength(6);
    await signUp(OWNER, "second@example.com");
    expect(await users()).toHaveLength(2);
  });

  // Unverified isn't unused: GitHub can report an unverified email, and an import or an admin tool can create users.
  it.each([
    ["is verified", "update user set email_verified = 1"],
    ["signs in with GitHub", "update account set provider_id = 'github'"],
    [
      "signs in with GitHub and a password",
      "insert into account (id, account_id, provider_id, user_id, created_at, updated_at) select 'g', '7', 'github', id, 0, 0 from user",
    ],
    [
      "has a session",
      "insert into session (id, expires_at, token, created_at, updated_at, user_id) select 's', 0, 't', 0, 0, id from user",
    ],
    ["has no way to sign in yet", "delete from account"],
  ])("never deletes an old account that %s", async (_label, change) => {
    await signUp(OWNER);
    await age(1_000);
    await app.sql(change);
    await signIn("wrong password");
    await signUp(INTRUDER, "other@example.com");
    expect(await users()).toHaveLength(2);
  });
});

describe("an address in capitals, and accounts that can't be deleted", () => {
  it("takes the link with the address typed in capitals", async () => {
    await signUp(OWNER);
    expect((await signIn(OWNER, lastToken(), "Owner@Example.com")).status).toBe(200);
  });

  it("accounts that can't be deleted don't keep the others from the sweep", async () => {
    await app.sql("create table profile (user_id text not null references user(id))");
    for (let index = 0; index < 21; index++) {
      const created = Date.now() - (index < 20 ? 72 : 48) * HOUR;
      await app.sql(
        "insert into user (id, name, email, email_verified, created_at, updated_at) values (?, 'n', ?, 0, ?, 0)",
        [`u${index}`, `old-${index}@example.com`, created],
      );
      await app.sql(
        "insert into account (id, account_id, provider_id, user_id, created_at, updated_at) values (?, ?, 'credential', ?, 0, 0)",
        [`a${index}`, `u${index}`, `u${index}`],
      );
    }
    await app.sql("insert into profile select id from user where id <> 'u20'");
    for (const n of [1, 2, 3]) await signUp(OWNER, `s${n}@example.com`);
    expect(await app.sql("select id from user where id = 'u20'")).toEqual([]);
  });
});
