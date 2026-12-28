import { randomBytes } from "node:crypto";
import { expect } from "vitest";
import { sqlScalar } from "./database.js";
import { authPost, sessionCookie } from "./http.js";
import { base, fromLink, resetLink, serverLog, verificationLink } from "./servers.js";
import { authIt, config, FAKE_GITHUB, MINUTES, PASSWORD } from "./stack.js";

/** Sign-up, email verification, sign-in, the forms, and where OAuth sends you. */
export function authAccountTests(): void {
  authIt(
    "signs up, signs in from the emailed link (which verifies the email), reads the session and shows it",
    async () => {
      const email = `forge-${randomBytes(4).toString("hex")}@example.com`;
      const headers = { "x-forwarded-for": "198.18.6.1" };
      const signUp = await authPost(base, "sign-up/email", { name: "Forge Test", email, password: PASSWORD }, headers);
      expect(signUp.status, await signUp.clone().text()).toBe(200);
      // Not signed in until the email is verified.
      expect(await signUp.json()).toMatchObject({ token: null, user: { email, emailVerified: false } });
      expect(sessionCookie(signUp)).not.toContain("session_token=");

      const early = await authPost(base, "sign-in/email", { email, password: PASSWORD }, headers);
      expect(early.status).toBe(403);
      expect(await early.json()).toMatchObject({ code: "EMAIL_NOT_VERIFIED" });

      // The link (console sender: the server log) is the sign-in page and does nothing by itself. The refused sign-in
      // mailed nothing (sendOnSignIn off: new links only from the limited resend endpoint).
      const link = await verificationLink(email);
      await new Promise((resolve) => setTimeout(resolve, 2000));
      expect(serverLog.split(`Email to ${email} `)).toHaveLength(2);
      const opened = await fetch(link, { redirect: "manual", headers });
      expect(opened.status).toBe(200);
      expect(sessionCookie(opened)).not.toContain("session_token=");
      const wrong = await authPost(
        base,
        "sign-in/email",
        { email, password: "not the password" },
        { ...headers, ...fromLink(link) },
      );
      expect(wrong.status).toBe(401);

      const other = { "x-forwarded-for": "198.18.6.9" }; // The limit: 3 sign-ins per 10 seconds per client.
      expect((await authPost(base, "sign-in/email", { email, password: PASSWORD }, other)).status).toBe(403);
      const signIn = await authPost(
        base,
        "sign-in/email",
        { email, password: PASSWORD },
        { ...other, ...fromLink(link) },
      );
      expect(signIn.status, await signIn.clone().text()).toBe(200);
      const cookie = sessionCookie(signIn);
      const session = await fetch(`${base}/api/auth/get-session`, { headers: { cookie, origin: base } });
      expect(await session.json()).toMatchObject({ user: { email, emailVerified: true } });
      const home = await (await fetch(`${base}/`, { headers: { cookie } })).text();
      expect(home).toContain("Signed in as");
      expect(home).toContain(email);
    },
  );

  // Sign-up used to answer 422 "already exists": anyone could test which emails have an account.
  authIt("sign-up answers the same for an email that already has an account, and mails it nothing", async () => {
    const email = `forge-${randomBytes(4).toString("hex")}@example.com`;
    const first = await authPost(
      base,
      "sign-up/email",
      { name: "A", email, password: PASSWORD },
      {
        "x-forwarded-for": "198.18.6.2",
      },
    );
    const again = await authPost(
      base,
      "sign-up/email",
      { name: "A", email, password: "another password 123" },
      {
        "x-forwarded-for": "198.18.6.3",
      },
    );
    expect([first.status, again.status]).toEqual([200, 200]);
    type SignUpBody = { token: unknown; user: Record<string, unknown> };
    const shape = (body: SignUpBody) => ({
      token: body.token,
      user: Object.keys(body.user).sort(),
      email: body.user.email,
      emailVerified: body.user.emailVerified,
    });
    expect(shape((await again.json()) as SignUpBody)).toEqual(shape((await first.json()) as SignUpBody));
    await verificationLink(email);
    await new Promise((resolve) => setTimeout(resolve, 2000));
    expect(serverLog.split(`Email to ${email} `)).toHaveLength(2);
  });

  authIt("a made-up or tampered link verifies nothing, nor does Better Auth's own endpoint for it", async () => {
    const email = `forge-${randomBytes(4).toString("hex")}@example.com`;
    const headers = { "x-forwarded-for": "198.18.6.4" };
    await authPost(base, "sign-up/email", { name: "T", email, password: PASSWORD }, headers);
    const link = await verificationLink(email);
    const token = new URL(link).searchParams.get("verify") ?? "";
    expect((await fetch(`${base}/api/auth/verify-email?token=${token}`, { redirect: "manual" })).status).toBe(404);
    for (const forged of ["made-up", `x${token.slice(1)}`]) {
      const signIn = await authPost(
        base,
        "sign-in/email",
        { email, password: PASSWORD },
        { ...headers, "x-verification-token": forged },
      );
      expect(signIn.status, forged).toBe(403);
    }
  });

  // The deletion runs on this stack's own database: packages/templates tests its rules on SQLite only.
  authIt("an account nobody verified in 24 hours is deleted when its address signs up again", async () => {
    const email = `forge-${randomBytes(4).toString("hex")}@example.com`;
    const headers = { "x-forwarded-for": "198.18.6.11" };
    await authPost(base, "sign-up/email", { name: "Squatter", email, password: "the squatter's password" }, headers);
    const squatted = await verificationLink(email);
    const dayAgo =
      config.database === "postgres-drizzle" ? "now() - interval '25 hours'" : "(unixepoch() - 90000) * 1000";
    sqlScalar(`update "user" set created_at = ${dayAgo} where email = '${email}'`);
    await authPost(base, "sign-up/email", { name: "Owner", email, password: PASSWORD }, headers);
    const link = await verificationLink(email, () => serverLog, 1);
    expect(link).not.toBe(squatted);
    const signIn = await authPost(
      base,
      "sign-in/email",
      { email, password: PASSWORD },
      { ...headers, ...fromLink(link) },
    );
    expect(signIn.status, `${await signIn.clone().text()}\n${serverLog.slice(-2000)}`).toBe(200);
    expect(serverLog).not.toContain("Unverified account not deleted");
  });

  authIt("the sign-in page says whether the link works, and never repeats the URL's own text", async () => {
    const email = `forge-${randomBytes(4).toString("hex")}@example.com`;
    await authPost(
      base,
      "sign-up/email",
      { name: "P", email, password: PASSWORD },
      { "x-forwarded-for": "198.18.6.10" },
    );
    // React escapes the apostrophes: compare on text without them. Next's own data repeats the query in a <script>, as
    // JSON: only what the page shows counts.
    const page = async (url: string) =>
      (await (await fetch(url)).text())
        .replace(/<script\b[\s\S]*?<\/script>/g, "")
        .replaceAll("&#x27;", "'")
        .replaceAll("<!-- -->", "");
    expect(await page(await verificationLink(email))).toContain("Sign in to verify your email.");
    // Anyone can send a link to this page: a token that doesn't work gets the fixed text.
    const failed = await page(`${base}/sign-in?verify=Call-555-0100`);
    expect(failed).toContain("That link has expired or isn't valid.");
    expect(failed).not.toContain("555-0100");
    expect(await page(`${base}/sign-in`)).not.toMatch(/verify your email|That link/);
  });

  // The resend endpoint takes any email without a session: it mails whoever owns it, so it's limited hard.
  authIt(
    "resending a link answers the same for any email and is limited to 3 per 10 minutes",
    async () => {
      const email = `forge-${randomBytes(4).toString("hex")}@example.com`;
      await authPost(
        base,
        "sign-up/email",
        { name: "R", email, password: PASSWORD },
        { "x-forwarded-for": "198.18.6.5" },
      );
      await verificationLink(email);
      const headers = { "x-forwarded-for": "198.18.6.6" };
      const resend = (address: string) => authPost(base, "send-verification-email", { email: address }, headers);
      const unknown = await resend(`nobody-${randomBytes(4).toString("hex")}@example.com`);
      const known = await resend(email);
      expect([unknown.status, known.status]).toEqual([200, 200]);
      expect(await unknown.json()).toEqual(await known.json());
      for (let attempt = 0; attempt < 40 && serverLog.split(`Email to ${email} `).length < 3; attempt++) {
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
      expect(serverLog.split(`Email to ${email} `)).toHaveLength(3);
      expect((await resend(email)).status).toBe(200);
      expect((await resend(email)).status).toBe(429);
      // Better Auth's own default (3 per minute) would let it through again by now: this rule's window is 10 minutes.
      await new Promise((resolve) => setTimeout(resolve, 61_000));
      expect((await resend(email)).status).toBe(429);
      // Sign-up + 2 resends = 3 verification links to this address in 10 minutes (EMAIL_LIMITS.perAddress). Another IP gets the
      // same 200, but the address gets no 4th email: changing IPs doesn't flood one inbox.
      const other = await authPost(base, "send-verification-email", { email }, { "x-forwarded-for": "198.18.6.7" });
      expect(other.status).toBe(200);
      await new Promise((resolve) => setTimeout(resolve, 2000));
      expect(serverLog.split(`Email to ${email} `)).toHaveLength(4);
      expect(serverLog).toContain("Email not sent: the limit for this address");
      // Reset links are counted apart: the owner still gets one after someone used up the verification links.
      await authPost(base, "request-password-reset", { email }, { "x-forwarded-for": "198.18.6.8" });
      expect(await resetLink(email)).toContain("/api/auth/reset-password/");
    },
    3 * MINUTES,
  );

  authIt("next start on localhost says the links are printed to its log when RESEND_API_KEY isn't set", () => {
    expect(serverLog).toContain("(verification and password reset links) are printed to this log");
  });

  // Submitted before the page's JS loads (slow network, Enter pressed early), a form without method="post" is a GET:
  // the password lands in the URL, the browser history and every proxy/CDN access log.
  authIt("the server-rendered sign-in and sign-up forms never submit the password as a GET", async () => {
    for (const page of ["sign-in", "sign-up"]) {
      const html = await (await fetch(`${base}/${page}`)).text();
      const forms = html.match(/<form\b[^>]*>[\s\S]*?<\/form>/g) ?? [];
      expect(
        forms.some((form) => form.includes('type="password"')),
        page,
      ).toBe(true);
      for (const form of forms) expect(form.match(/^<form\b[^>]*>/)?.[0], page).toMatch(/\bmethod="post"/);
      // What that early submit does: a POST to the page itself, which just renders it again (the body is ignored).
      const early = await fetch(`${base}/${page}`, {
        method: "POST",
        // Exactly what a browser sends for a form (fetch would add ";charset=UTF-8", which Next treats differently).
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ email: "a@example.com", password: "correct horse battery staple" }).toString(),
      });
      expect(early.status, page).toBe(200);
    }
  });

  authIt("OAuth: a configured provider sends you to its authorize URL, an unconfigured one stays off", async () => {
    const github = await authPost(base, "sign-in/social", { provider: "github", callbackURL: "/" });
    expect(github.status, await github.clone().text()).toBe(200);
    const { url } = (await github.json()) as { url: string };
    const authorize = new URL(url);
    expect(`${authorize.origin}${authorize.pathname}`).toBe("https://github.com/login/oauth/authorize");
    expect(authorize.searchParams.get("client_id")).toBe(FAKE_GITHUB.GITHUB_CLIENT_ID);
    expect(authorize.searchParams.get("redirect_uri")).toBe(`${base}/api/auth/callback/github`);

    const google = await authPost(base, "sign-in/social", { provider: "google", callbackURL: "/" });
    expect(google.ok).toBe(false);

    // React separates the two text nodes with <!-- -->: "Continue with <!-- -->GitHub".
    const signIn = (await (await fetch(`${base}/sign-in`)).text()).replaceAll("<!-- -->", "");
    expect(signIn).toContain("Continue with GitHub");
    expect(signIn).not.toContain("Continue with Google");
  });
}
