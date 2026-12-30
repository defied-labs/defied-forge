import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type AuthApp, startAuthApp } from "./auth-harness/app.ts";
import { GITHUB_TOKENS, signInWithGitHub, stubGitHub } from "./auth-harness/github.ts";

/**
 * What the generated auth.ts turns on in Better Auth, seen from outside: each of these is one option or hook that could
 * be dropped while every file still compiles (test-authenticator, 26/12: 21 of 37 such edits failed only a snapshot).
 */
const EMAIL = "owner@example.com";
const PASSWORD = "correct horse battery";
const GITHUB = { GITHUB_CLIENT_ID: "id", GITHUB_CLIENT_SECRET: "secret" };
const PRODUCTION = { NODE_ENV: "production" };

let app: AuthApp;
afterEach(async () => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  await app.close();
});

const from = (ip: string) => ({ "x-forwarded-for": ip });
const signUp = (email = EMAIL, headers = {}) =>
  app.post("sign-up/email", { name: "N", email, password: PASSWORD }, headers);
const signIn = (password: string, headers = {}) => app.post("sign-in/email", { email: EMAIL, password }, headers);
const verify = () => app.sql("update user set email_verified = 1");
const cookieOf = (response: Response) =>
  response.headers
    .getSetCookie()
    .map((each) => each.split(";")[0])
    .join("; ");
const session = async (cookie: string) => (await app.get("/api/auth/get-session", { cookie })).json();
/** Only the clock moves: timers and I/O go on. */
const at = (time: number) => vi.useFakeTimers({ toFake: ["Date"], now: time });

describe("an account from GitHub", () => {
  beforeEach(async () => {
    app = await startAuthApp(GITHUB);
  });

  it("keeps its tokens encrypted, and no ID token", async () => {
    stubGitHub({ email: EMAIL });
    await signInWithGitHub(app);
    const [stored] = await app.sql(
      "select access_token as access, refresh_token as refresh, id_token as id from account",
    );
    for (const [token, sent] of [
      [stored?.access, GITHUB_TOKENS.access_token],
      [stored?.refresh, GITHUB_TOKENS.refresh_token],
    ]) {
      expect(String(token).length).toBeGreaterThan(20);
      expect(token).not.toContain(sent);
    }
    expect(stored?.id).toBeNull();
    // Again: a later sign-in updates the row instead of creating it.
    await signInWithGitHub(app);
    expect(await app.sql("select id_token as id from account")).toMatchObject([{ id: null }]);
  });

  it("stores at most 100 characters of the name, and no oversized image URL", async () => {
    stubGitHub({ email: EMAIL, name: "n".repeat(500), avatar_url: `https://x/${"i".repeat(3000)}` });
    await signInWithGitHub(app);
    expect(await app.sql("select name, image from user")).toMatchObject([{ name: "n".repeat(100), image: null }]);
  });

  it("is linked to a password account only once that account's email is verified", async () => {
    stubGitHub({ email: EMAIL });
    await signUp();
    expect((await signInWithGitHub(app)).headers.get("location")).toMatch(/error=/);
    const providers = async () => (await app.sql("select provider_id as p from account order by p")).map(({ p }) => p);
    expect(await providers()).toEqual(["credential"]);
    await verify();
    expect((await signInWithGitHub(app)).headers.get("location")).toBe("/");
    expect(await providers()).toEqual(["credential", "github"]);
  });
});

describe("a password reset", () => {
  const NEW = "a brand new password";
  /** Asks for a reset and follows the emailed link to the page: the token it lands with. */
  async function resetToken(): Promise<string> {
    await app.post("request-password-reset", { email: EMAIL, redirectTo: "/reset-password" });
    const [link = ""] = /http:\S+reset-password\S+/.exec(app.mails.at(-1) ?? "") ?? [];
    const landed = await app.get(link);
    return new URL(landed.headers.get("location") ?? "", "http://localhost:3000").searchParams.get("token") ?? "";
  }
  const reset = (token: string) => app.post("reset-password", { newPassword: NEW, token });

  beforeEach(async () => {
    app = await startAuthApp();
    await signUp();
  });

  it("signs the user out everywhere", async () => {
    await verify();
    const cookie = cookieOf(await signIn(PASSWORD));
    expect(await session(cookie)).toMatchObject({ user: { email: EMAIL } });
    expect((await reset(await resetToken())).status).toBe(200);
    expect(await session(cookie)).toBeNull();
    expect((await signIn(PASSWORD)).status).toBe(401);
  });

  it("marks the address verified: the link was read in that mailbox", async () => {
    expect((await signIn(PASSWORD)).status).toBe(403);
    await reset(await resetToken());
    expect((await signIn(NEW)).status).toBe(200);
  });

  it("spends its link and every other reset link of the user, and nobody else's", async () => {
    await signUp("other@example.com");
    await app.post("request-password-reset", { email: "other@example.com" });
    const [older, used] = [await resetToken(), await resetToken()];
    expect(older).not.toBe(used);
    expect((await reset(used)).status).toBe(200);
    for (const spent of [used, older]) {
      const refused = await reset(spent);
      // The code use-reset-password.ts shows "this link can't be used" for.
      expect([refused.status, ((await refused.json()) as { code: string }).code]).toEqual([400, "INVALID_TOKEN"]);
    }
    expect(await app.sql("select id from verification")).toHaveLength(1);
  });

  // Red team, 30/12: anyone could use up an address's 3 links with ones that open an error page, or another page.
  it.each([[undefined], ["/"], ["/sign-up"]])(
    "is mailed a link to the reset page even when asked for with redirectTo %s",
    async (redirectTo) => {
      await app.post("request-password-reset", { email: EMAIL, redirectTo });
      const [link = ""] = /http:\S+reset-password\S+/.exec(app.mails.at(-1) ?? "") ?? [];
      const landed = new URL((await app.get(link)).headers.get("location") ?? "", "http://localhost:3000");
      expect(landed.pathname).toBe("/reset-password");
      expect((await reset(landed.searchParams.get("token") ?? "")).status).toBe(200);
    },
  );

  it("stores no working token: a database dump gives no way in", async () => {
    const token = await resetToken();
    expect(token.length).toBeGreaterThan(10);
    expect(JSON.stringify(await app.sql("select * from verification"))).not.toContain(token);
  });
});

describe("limits in production", () => {
  beforeEach(async () => {
    app = await startAuthApp(PRODUCTION);
  });

  it.each(["request-password-reset", "send-verification-email"])(
    "%s: 3 per 10 minutes and client, whatever the address",
    async (path) => {
      const start = Date.now();
      const send = async (seconds: number) => {
        at(start + seconds * 1000);
        return (await app.post(path, { email: `after-${seconds}@example.com` })).status;
      };
      // 61 seconds apart, past Better Auth's own window (3 per minute). It counts 10 minutes from the last one let through.
      const statuses: number[] = [];
      for (const seconds of [0, 61, 122, 183, 122 + 595]) statuses.push(await send(seconds));
      expect(statuses).toEqual([200, 200, 200, 429, 429]);
      expect((await app.post(path, { email: EMAIL }, from("198.18.0.9"))).status).toBe(200);
      expect(await send(122 + 605)).toBe(200);
    },
  );

  it("counts sign-ins per client IP, and an IPv6 customer's whole /48 as one", async () => {
    const tries = async (ips: string[]) => {
      const statuses: number[] = [];
      for (const ip of ips) statuses.push((await signIn("wrong password", from(ip))).status);
      return statuses;
    };
    expect(await tries(Array(4).fill("198.18.0.5"))).toEqual([401, 401, 401, 429]);
    expect(await tries(["198.18.0.6"])).toEqual([401]);
    expect(await tries([1, 2, 3, 4].map((subnet) => `2001:db8:1:${subnet}00::1`))).toEqual([401, 401, 401, 429]);
    expect(await tries(["2001:db8:2:1::1"])).toEqual([401]);
  });

  it("counts no request to a path Better Auth doesn't have", async () => {
    await app.get("/api/auth/get-session");
    const before = await app.sql("select key from rate_limit");
    expect(before).toHaveLength(1);
    for (const made of ["a", "b", "c"]) expect((await app.get(`/api/auth/${made}`)).status).toBe(404);
    expect(await app.sql("select key from rate_limit")).toEqual(before);
  });
});

// Better Auth's own default turns origin checks off wherever TEST is set, and Vitest hands it to every process it starts,
// a dev server included: any website open in the browser could then sign up, or try passwords.
describe("another site's page, where the environment says TEST", () => {
  it.each(["development", "production", "test"])("is refused under NODE_ENV=%s", async (NODE_ENV) => {
    app = await startAuthApp({ NODE_ENV, TEST: "true" });
    expect((await signUp(EMAIL, { origin: "https://evil.example", cookie: "a=b" })).status).toBe(403);
    const away = { email: EMAIL, redirectTo: "https://evil.example/reset" };
    expect((await app.post("request-password-reset", away)).status).toBe(403);
    expect((await signUp()).status).toBe(200);
  });
});

describe("the client IP the limits count by", () => {
  const PASS = 401;
  const LIMITED = 429;
  /** Four wrong sign-ins with these headers: the 4th is over Better Auth's 3 per 10 seconds, if they are one client. */
  async function fourTries(headers: (attempt: number) => Record<string, string>): Promise<number[]> {
    const statuses: number[] = [];
    for (let attempt = 1; attempt <= 4; attempt++) {
      statuses.push((await signIn("wrong password", headers(attempt))).status);
    }
    return statuses;
  }

  it("comes from AUTH_IP_HEADER: a new x-forwarded-for on every request changes nothing", async () => {
    app = await startAuthApp({ ...PRODUCTION, AUTH_IP_HEADER: "x-real-ip" });
    const client = (ip: string) => (n: number) => ({ "x-real-ip": ip, "x-forwarded-for": `198.18.7.${n}` });
    expect(await fourTries(client("203.0.113.1"))).toEqual([PASS, PASS, PASS, LIMITED]);
    expect((await fourTries(client("203.0.113.2")))[0]).toBe(PASS);
  });

  it("with TRUSTED_PROXIES, is the last address they didn't add: what the client sent before it changes nothing", async () => {
    app = await startAuthApp({ ...PRODUCTION, AUTH_IP_HEADER: "", TRUSTED_PROXIES: "10.0.0.0/8" });
    const client = (ip: string) => (n: number) => ({ "x-forwarded-for": `198.18.7.${n}, ${ip}, 10.0.0.1` });
    expect(await fourTries(client("203.0.113.1"))).toEqual([PASS, PASS, PASS, LIMITED]);
    expect((await fourTries(client("203.0.113.2")))[0]).toBe(PASS);
  });
});

describe("requests larger than the app sends", () => {
  beforeEach(async () => {
    app = await startAuthApp(GITHUB);
  });

  it("a body over 16 KB is refused before Better Auth sees it, with or without its length declared", async () => {
    const large = { name: "N", email: EMAIL, password: PASSWORD, extra: "x".repeat(20_000) };
    expect((await app.post("sign-up/email", large)).status).toBe(413);
    expect((await app.post("sign-up/email", large, { "content-length": "20" })).status).toBe(413);
    expect(await app.sql("select id from user")).toEqual([]);
  });

  it("a long name, and additionalData on an OAuth start, are refused (422) and store nothing", async () => {
    const long = { name: "n".repeat(101), email: EMAIL, password: PASSWORD };
    expect((await app.post("sign-up/email", long)).status).toBe(422);
    const start = { provider: "github", callbackURL: "/", additionalData: { a: 1 } };
    expect((await app.post("sign-in/social", start)).status).toBe(422);
    expect(await app.sql("select id from user union all select id from verification")).toEqual([]);
  });

  it("a profile update with a name or image that isn't text is refused (422) and changes nothing", async () => {
    await signUp();
    await verify();
    const cookie = cookieOf(await signIn(PASSWORD));
    const update = async (body: object) => (await app.post("update-user", body, { cookie })).status;
    for (const body of [{ name: { a: 1 } }, { name: 42 }, { name: null }, { image: ["x"] }, { image: true }])
      expect(await update(body), JSON.stringify(body)).toBe(422);
    expect(await app.sql("select name, image from user")).toMatchObject([{ name: "N", image: null }]);
    expect(await update({ name: "Ada", image: "https://x/a.png" })).toBe(200);
    expect(await update({ image: null })).toBe(200);
    expect(await app.sql("select name, image from user")).toMatchObject([{ name: "Ada", image: null }]);
  });

  it("a session keeps at most 512 characters of the User-Agent", async () => {
    await signUp();
    await verify();
    await signIn(PASSWORD, { "user-agent": "u".repeat(5000) });
    expect(await app.sql("select length(user_agent) as n from session")).toMatchObject([{ n: 512 }]);
  });
});

describe("emails", () => {
  it("a refused sign-in sends no new link by itself", async () => {
    app = await startAuthApp();
    await signUp();
    expect((await signIn(PASSWORD)).status).toBe(403);
    expect(app.mails).toHaveLength(1);
  });

  it("one address gets at most 3 links of a kind in 10 minutes, whoever asks", async () => {
    app = await startAuthApp();
    await signUp();
    for (let n = 0; n < 5; n++) await app.post("request-password-reset", { email: EMAIL }, from(`198.18.1.${n}`));
    expect(app.mails.filter((mail) => mail.includes("/reset-password/"))).toHaveLength(3);
  });
});

describe("where OAuth comes back to", () => {
  const redirectUri = async () => {
    const start = await app.post("sign-in/social", { provider: "github", callbackURL: "/" });
    return new URL(((await start.json()) as { url: string }).url).searchParams.get("redirect_uri");
  };

  it("in development, the port the dev server runs on; in production, BETTER_AUTH_URL", async () => {
    app = await startAuthApp({ ...GITHUB, NODE_ENV: "development", PORT: "3101" });
    expect(await redirectUri()).toBe("http://localhost:3101/api/auth/callback/github");
    await app.close();
    app = await startAuthApp({ ...GITHUB, ...PRODUCTION, PORT: "3101" });
    expect(await redirectUri()).toBe("http://localhost:3000/api/auth/callback/github");
  });
});

describe("the server's start (src/instrumentation.ts)", () => {
  const BROKEN = { ...PRODUCTION, BETTER_AUTH_SECRET: "too-short", NEXT_RUNTIME: "nodejs" };
  /** Next calls register() once, when the server starts. */
  async function startServer(): Promise<number | undefined> {
    const exit = vi.spyOn(process, "exit").mockImplementation((code) => {
      throw new Error(`exit ${code}`);
    });
    const instrumentation = "@/instrumentation";
    try {
      const { register } = (await import(instrumentation)) as { register: () => Promise<void> };
      await register().catch((error: Error) => {
        if (!error.message.startsWith("exit ")) throw error;
      });
      return exit.mock.calls[0]?.[0] as number | undefined;
    } finally {
      exit.mockRestore();
    }
  }

  it("stops on unusable auth settings, with the reason", async () => {
    app = await startAuthApp(BROKEN);
    expect(await startServer()).toBe(1);
    expect(app.problems.join("\n")).toMatch(/Auth can't run in production:\n- BETTER_AUTH_SECRET/);
  });

  it("without it, unusable settings still create no Better Auth", async () => {
    app = await startAuthApp(BROKEN);
    expect(() => app.getAuth()).toThrow(/Auth can't run in production/);
  });

  it("runs with usable ones", async () => {
    app = await startAuthApp({ ...PRODUCTION, NEXT_RUNTIME: "nodejs" });
    expect(await startServer()).toBeUndefined();
    expect(() => app.getAuth()).not.toThrow();
  });

  it("under next dev on another port, says which OAuth callback URLs to allow", async () => {
    const dev = { NODE_ENV: "development", __NEXT_DEV_SERVER: "1", NEXT_RUNTIME: "nodejs", PORT: "3101" };
    app = await startAuthApp({ ...GITHUB, ...dev });
    expect(await startServer()).toBeUndefined();
    expect(app.mails.join("\n")).toContain("http://localhost:3101/api/auth/callback/github");
  });
});

type Instance = {
  options: { plugins?: { id: string }[] };
  $context: Promise<{ internalAdapter: { updateUser: (id: string, data: object) => Promise<unknown> } }>;
};

describe("options nothing else reaches", () => {
  it("caps the name on every later write too, not only when the account is created", async () => {
    app = await startAuthApp();
    await signUp();
    const { internalAdapter } = await (app.getAuth() as Instance).$context;
    const [user] = await app.sql("select id from user");
    await internalAdapter.updateUser(String(user?.id), { name: "n".repeat(500) });
    expect(await app.sql("select length(name) as n from user")).toMatchObject([{ n: 100 }]);
  });

  it("in production, trusts no localhost origin, whatever PORT says", async () => {
    app = await startAuthApp({ ...PRODUCTION, PORT: "3101" });
    expect((await signUp(EMAIL, { origin: "http://localhost:3101", cookie: "a=b" })).status).toBe(403);
  });

  it("in development, trusts the port being served, also when BETTER_AUTH_URL names another", async () => {
    app = await startAuthApp({ NODE_ENV: "development", PORT: "3101", BETTER_AUTH_URL: "http://localhost:8080" });
    const page = (port: number) => ({ origin: `http://localhost:${port}`, cookie: "a=b" });
    expect((await signUp(EMAIL, page(3101))).status).toBe(200);
    expect((await signUp(EMAIL, page(3102))).status).toBe(403);
  });

  it("keeps nextCookies() last, for Server Actions", async () => {
    app = await startAuthApp();
    expect((app.getAuth() as Instance).options.plugins?.at(-1)?.id).toBe("next-cookies");
  });

  it("says at startup when a deployed app can send no email", async () => {
    const deployed = { BETTER_AUTH_URL: "https://app.example.com", AUTH_IP_HEADER: "x-real-ip" };
    app = await startAuthApp({ ...PRODUCTION, ...deployed, NEXT_RUNTIME: "nodejs" });
    const instrumentation = "@/instrumentation";
    await ((await import(instrumentation)) as { register: () => Promise<void> }).register();
    expect(app.problems.join("\n")).toMatch(/no email is sent/);
  });
});

describe("the mail provider is slow", () => {
  const open: (() => void)[] = [];
  let hold = false;
  const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  beforeEach(async () => {
    open.length = 0;
    hold = false;
    app = await startAuthApp({ RESEND_API_KEY: "re_test", EMAIL_FROM: "a@example.com" });
    vi.stubGlobal("fetch", () =>
      hold
        ? new Promise<Response>((resolve) => open.push(() => resolve(Response.json({}))))
        : Promise.resolve(Response.json({})),
    );
  });
  /** The route itself: app.post also waits for what runs after the response. */
  async function answer(path: string, body: object): Promise<number | string> {
    const module = "@/app/api/auth/[...all]/route";
    const { POST } = (await import(module)) as { POST: (request: Request) => Promise<Response> };
    const headers = { origin: "http://localhost:3000", "content-type": "application/json" };
    const request = new Request(`http://localhost:3000/api/auth/${path}`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });
    return Promise.race([POST(request).then((response) => response.status), pause(5_000).then(() => "waiting")]);
  }
  const drain = async () => {
    for (let quiet = 0; quiet < 3; quiet = open.length ? 0 : quiet + 1) {
      open.shift()?.();
      await pause(50);
    }
  };

  it.each([
    ["sign-up/email", { name: "N", email: "new@example.com", password: PASSWORD }],
    ["request-password-reset", { email: EMAIL }],
  ])("%s answers while the email is still being sent", async (path, body) => {
    await signUp();
    hold = true;
    try {
      expect(await answer(path, body)).toBe(200);
    } finally {
      await pause(200);
      await drain();
    }
  });

  it("sends at most 5 emails at once", async () => {
    hold = true;
    try {
      for (let n = 0; n < 7; n++) {
        await answer("sign-up/email", { name: "N", email: `q${n}@example.com`, password: PASSWORD });
      }
      await pause(500);
      expect(open).toHaveLength(5);
    } finally {
      await drain();
    }
  });
});
