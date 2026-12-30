import { randomBytes } from "node:crypto";
import { expect } from "vitest";
import { sqlScalar } from "./database.js";
import { authPost, waitForPage } from "./http.js";
import { freePort, startNext, stopProcessTree } from "./processes.js";
import { base, emailsTo, fromLink, resetLink, signUpVerified, verificationLink } from "./servers.js";
import { authIt, MINUTES, PASSWORD } from "./stack.js";

const NEW_PASSWORD = "another correct horse";
const newEmail = () => `forge-${randomBytes(4).toString("hex")}@example.com`;
const from = (ip: string) => ({ "x-forwarded-for": ip });
const askReset = (email: string, ip: string) =>
  authPost(base, "request-password-reset", { email, redirectTo: "/reset-password" }, from(ip));

/** Opens the emailed link like a browser: the token it hands to /reset-password. */
async function tokenFrom(link: string): Promise<string> {
  const opened = await fetch(link, { redirect: "manual" });
  expect(opened.status).toBe(302);
  const landed = new URL(opened.headers.get("location") ?? "", base);
  expect(landed.pathname).toBe("/reset-password");
  return landed.searchParams.get("token") ?? "";
}

/** Forgotten passwords: who gets a link, what it changes, and where it must never be written. */
export function authPasswordResetTests(): void {
  authIt("a password reset ends every session and every other reset link, and its link works once", async () => {
    const email = newEmail();
    const cookie = await signUpVerified(email, from("198.18.7.1"));
    const session = async () =>
      (await fetch(`${base}/api/auth/get-session`, { headers: { cookie, origin: base } })).json();
    expect(await session()).toMatchObject({ user: { email } });

    expect((await askReset(email, "198.18.7.2")).status).toBe(200);
    const token = await tokenFrom(await resetLink(email));
    expect(token).not.toBe("");
    expect((await askReset(email, "198.18.7.2")).status).toBe(200);
    const spareToken = await tokenFrom(await resetLink(email, 1));
    expect(spareToken).not.toBe(token);
    // Stored hashed: reading the database must not be enough to change someone's password.
    expect(Number(sqlScalar("select count(*) from verification where identifier like 'reset-password:%'"))).toBe(0);
    expect(Number(sqlScalar(`select count(*) from verification where identifier like '%${token}%'`))).toBe(0);

    const reset = (newPassword: string) => authPost(base, "reset-password", { newPassword, token }, from("198.18.7.2"));
    expect((await reset("short")).status).toBe(400);
    expect((await reset(NEW_PASSWORD)).status).toBe(200);
    expect(await session()).toBeNull();
    const again = await reset("yet another password");
    expect(again.status).toBe(400);
    expect(await again.json()).toMatchObject({ code: "INVALID_TOKEN" });
    const spare = await authPost(
      base,
      "reset-password",
      { newPassword: "x".repeat(12), token: spareToken },
      from("198.18.7.2"),
    );
    expect(spare.status).toBe(400);
    expect(await spare.json()).toMatchObject({ code: "INVALID_TOKEN" });

    const signIn = (password: string) => authPost(base, "sign-in/email", { email, password }, from("198.18.7.3"));
    expect((await signIn(PASSWORD)).status).toBe(401);
    expect((await signIn(NEW_PASSWORD)).status).toBe(200);
  });

  // Someone registers another person's address with their own password. The owner asks for a reset: the link proves the
  // mailbox is theirs, so the account becomes theirs and verified, and the first password stops working.
  authIt("the owner of an address takes back an account someone else registered with it", async () => {
    const email = newEmail();
    const squatter = { email, password: "the squatter's password" };
    await authPost(base, "sign-up/email", { name: "Squatter", ...squatter }, from("198.18.7.4"));
    // The owner opens the first email and tries a password of their own: that must not verify the squatter's account.
    const link = await verificationLink(email);
    expect((await fetch(link)).status).toBe(200);
    const tried = { email, password: NEW_PASSWORD };
    const first = await authPost(base, "sign-in/email", tried, { ...from("198.18.7.5"), ...fromLink(link) });
    expect(first.status).toBe(401);
    expect((await authPost(base, "sign-in/email", squatter, from("198.18.7.4"))).status).toBe(403);

    await askReset(email, "198.18.7.5");
    const token = await tokenFrom(await resetLink(email));
    expect(
      (await authPost(base, "reset-password", { newPassword: NEW_PASSWORD, token }, from("198.18.7.5"))).status,
    ).toBe(200);
    expect((await authPost(base, "sign-in/email", squatter, from("198.18.7.6"))).status).toBe(401);
    const owner = { email, password: NEW_PASSWORD };
    expect((await authPost(base, "sign-in/email", owner, from("198.18.7.6"))).status).toBe(200);
  });

  authIt("a reset verifies an address that wasn't yet: the link proves the mailbox", async () => {
    const email = newEmail();
    await authPost(base, "sign-up/email", { name: "New", email, password: PASSWORD }, from("198.18.7.7"));
    await askReset(email, "198.18.7.7");
    const token = await tokenFrom(await resetLink(email));
    await authPost(base, "reset-password", { newPassword: NEW_PASSWORD, token }, from("198.18.7.7"));
    const signIn = await authPost(base, "sign-in/email", { email, password: NEW_PASSWORD }, from("198.18.7.7"));
    expect(signIn.status, await signIn.clone().text()).toBe(200);
  });

  authIt("asking for a reset answers the same for an unknown address, and 3 times per 10 minutes", async () => {
    const [known, unknown] = [newEmail(), newEmail()];
    await authPost(base, "sign-up/email", { name: "K", email: known, password: PASSWORD }, from("198.18.7.8"));
    const answers = [await askReset(unknown, "198.18.7.9"), await askReset(known, "198.18.7.9")];
    expect(answers.map(({ status }) => status)).toEqual([200, 200]);
    const [first, second] = await Promise.all(answers.map((answer) => answer.json()));
    expect(first).toEqual(second);
    await resetLink(known);
    expect(emailsTo(unknown)).toBe(0);
    expect((await askReset(unknown, "198.18.7.9")).status).toBe(200);
    expect((await askReset(unknown, "198.18.7.9")).status).toBe(429);
  });

  authIt("a made-up reset link says it can't be used, and its page never submits the password as a GET", async () => {
    const opened = await fetch(`${base}/api/auth/reset-password/made-up?callbackURL=%2Freset-password`, {
      redirect: "manual",
    });
    const landed = new URL(opened.headers.get("location") ?? "", base);
    expect(`${landed.pathname}${landed.search}`).toBe("/reset-password?error=INVALID_TOKEN");
    const text = async (path: string) => (await (await fetch(`${base}${path}`)).text()).replaceAll("&#x27;", "'");
    expect(await text(`${landed.pathname}${landed.search}`)).toContain("This link can't be used");
    expect(await text("/reset-password?token=anything")).toMatch(/<form\b[^>]*method="post"/);
    expect(await text("/forgot-password")).toMatch(/<form\b[^>]*method="post"/);
  });

  // Without an email provider links are printed to the log. On a deployed server, anyone who reads the logs could ask
  // for a reset of any account, or verify an address that isn't theirs: no link is printed there.
  authIt(
    "a deployed server without an email provider says nobody can verify, and never writes a link to its log",
    async () => {
      const email = newEmail();
      await signUpVerified(email, from("198.18.7.10"));
      const port = await freePort();
      const origin = "https://app.example.com";
      // NODE_ENV=staging at runtime changes nothing: the build is a production one.
      const settings = { BETTER_AUTH_URL: origin, AUTH_IP_HEADER: "x-real-ip", NODE_ENV: "staging" };
      const server = startNext(port, settings);
      try {
        await waitForPage(`http://127.0.0.1:${port}/`, 60_000).catch((error: Error) => {
          throw new Error(`${error.message}\nnext start output:\n${server.log()}`);
        });
        expect(server.log()).toContain("no email is sent: nobody can verify an address");
        const post = (path: string, body: Record<string, unknown>) =>
          authPost(`http://127.0.0.1:${port}`, path, body, { origin, "x-real-ip": "198.18.7.11" });
        const asked = await post("request-password-reset", { email, redirectTo: "/reset-password" });
        expect(asked.status, server.log()).toBe(200);
        const signUp = await post("sign-up/email", { name: "N", email: newEmail(), password: PASSWORD });
        expect(signUp.status, server.log()).toBe(200);
        const refused = () => server.log().split("Email not sent: set RESEND_API_KEY").length - 1;
        await expect.poll(refused, { timeout: 10_000 }).toBe(2);
        expect(server.log()).not.toMatch(/\/reset-password\/|verify=/);
      } finally {
        await stopProcessTree(server.process);
      }
    },
    3 * MINUTES,
  );
}
