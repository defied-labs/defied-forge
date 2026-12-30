import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { expect } from "vitest";
import { sqlScalar } from "./database.js";
import { startGitHubStub } from "./github-stub.js";
import { authPost, sessionCookie, waitForPage } from "./http.js";
import { exitCode, freePort, portIsFree, startNext, stopProcessTree } from "./processes.js";
import { fromLink, verificationLink } from "./servers.js";
import { app, authIt, FAKE_GITHUB, FAKE_GOOGLE, MINUTES, PASSWORD } from "./stack.js";

/** `next start` with other settings: callbacks, account linking, startup refusals, client IPs. */
export function authProductionTests(): void {
  authIt(
    "production: OAuth callbacks use BETTER_AUTH_URL, whatever port the server runs on",
    async () => {
      const port = await freePort();
      const configured = "http://localhost:3000";
      const server = startNext(port, { BETTER_AUTH_URL: configured, ...FAKE_GITHUB });
      try {
        await waitForPage(`http://127.0.0.1:${port}/`, 60_000).catch((error: Error) => {
          throw new Error(`${error.message}\nnext start output:\n${server.log()}`);
        });
        const github = await authPost(
          `http://127.0.0.1:${port}`,
          "sign-in/social",
          { provider: "github", callbackURL: "/" },
          { origin: configured, "x-forwarded-for": "198.18.3.1" },
        );
        expect(github.status, `${await github.clone().text()}\n${server.log()}`).toBe(200);
        const { url } = (await github.json()) as { url: string };
        expect(new URL(url).searchParams.get("redirect_uri")).toBe(`${configured}/api/auth/callback/github`);
        expect(server.log()).not.toContain("/api/auth/callback/");
      } finally {
        await stopProcessTree(server.process);
      }
    },
    3 * MINUTES,
  );

  // Account squatting: someone signs up with another person's email and never verifies it. When the owner later signs
  // in with GitHub (which says the email is theirs and verified), linking it would hand them the squatter's account,
  // password included: accountLinking.requireLocalEmailVerified refuses. Once that account is verified, GitHub links.
  // GitHub itself is a local stub: a preload sends the server's fetches to github.com / api.github.com there.
  authIt(
    "GitHub sign-in doesn't link to an unverified local account with its email; it links once that email is verified",
    async () => {
      const email = `forge-squat-${randomBytes(4).toString("hex")}@example.com`;
      const github = await startGitHubStub({ id: 4242, login: "forge-owner", name: "Owner", email });
      const port = await freePort();
      const serverBase = `http://127.0.0.1:${port}`;
      const server = startNext(port, {
        BETTER_AUTH_URL: serverBase,
        ...FAKE_GITHUB,
        FORGE_GITHUB_STUB: github.url,
        NODE_OPTIONS: `--import=${pathToFileURL(github.preload).href}`,
      });
      const headers = { origin: serverBase, "x-forwarded-for": "198.18.6.1" };
      /** The whole GitHub flow as a browser runs it: start, GitHub's redirect back with a code, the callback. */
      const signInWithGitHub = async () => {
        const start = await authPost(serverBase, "sign-in/social", { provider: "github", callbackURL: "/" }, headers);
        expect(start.status, `${await start.clone().text()}\n${server.log()}`).toBe(200);
        const state = new URL(((await start.json()) as { url: string }).url).searchParams.get("state") ?? "";
        const callback = await fetch(`${serverBase}/api/auth/callback/github?code=stub-code&state=${state}`, {
          redirect: "manual",
          headers: { ...headers, cookie: sessionCookie(start) },
        });
        return {
          status: callback.status,
          location: callback.headers.get("location") ?? "",
          cookie: sessionCookie(callback),
        };
      };
      const githubAccounts = () =>
        Number(
          sqlScalar(
            `select count(*) from account a join "user" u on u.id = a.user_id where u.email = '${email}' and a.provider_id = 'github'`,
          ),
        );
      try {
        await waitForPage(`${serverBase}/`, 60_000).catch((error: Error) => {
          throw new Error(`${error.message}\nnext start output:\n${server.log()}`);
        });
        // The squatter: an email + password account nobody verified.
        const signUp = await authPost(
          serverBase,
          "sign-up/email",
          { name: "Squatter", email, password: PASSWORD },
          headers,
        );
        expect(signUp.status, await signUp.clone().text()).toBe(200);

        const refused = await signInWithGitHub();
        expect(refused.status, server.log()).toBe(302);
        expect(refused.location).toMatch(/error=/);
        expect(refused.cookie).not.toMatch(/session_token=/);
        expect(githubAccounts()).toBe(0);
        // The stub was really asked: the code exchange (with the app's credentials), then the profile and emails.
        expect(github.requests.map((request) => request.split(" ").slice(0, 2).join(" "))).toEqual([
          "POST /github.com/login/oauth/access_token",
          "GET /api.github.com/user",
          "GET /api.github.com/user/emails",
        ]);
        expect(github.requests[0]).toContain("forge-test-client");

        // An account whose email was verified, with the emailed link and its password: now GitHub may link to it.
        const token = fromLink(await verificationLink(email, server.log));
        const verified = await authPost(
          serverBase,
          "sign-in/email",
          { email, password: PASSWORD },
          { ...headers, ...token },
        );
        expect(verified.status, await verified.clone().text()).toBe(200);
        const linked = await signInWithGitHub();
        expect(linked.status, server.log()).toBe(302);
        expect(linked.location).not.toMatch(/error=/);
        expect(linked.cookie).toMatch(/session_token=/);
        expect(githubAccounts()).toBe(1);
      } finally {
        await stopProcessTree(server.process);
        await github.close();
      }
    },
    3 * MINUTES,
  );

  // Posting a Google ID token skips state and PKCE (its nonce is optional): only the redirect flow is allowed.
  authIt(
    "Google sign-in with a posted ID token is refused; the redirect flow still starts",
    async () => {
      const port = await freePort();
      const origin = "http://localhost:3000";
      const server = startNext(port, { BETTER_AUTH_URL: origin, ...FAKE_GOOGLE });
      const serverBase = `http://127.0.0.1:${port}`;
      // A client IP of its own: rate-limit counters are in the shared database, and earlier tests post to this path.
      const headers = { origin, "x-forwarded-for": "198.18.3.2" };
      try {
        await waitForPage(`${serverBase}/`, 60_000).catch((error: Error) => {
          throw new Error(`${error.message}\nnext start output:\n${server.log()}`);
        });
        const posted = await authPost(
          serverBase,
          "sign-in/social",
          { provider: "google", callbackURL: "/", idToken: { token: "not-a-real-id-token" } },
          headers,
        );
        // Without the option this is 401 "Invalid token": Better Auth tried to verify it.
        expect(posted.status, `${await posted.clone().text()}\n${server.log()}`).toBe(404);
        expect(await posted.text()).toContain("id_token not supported");
        const redirect = await authPost(
          serverBase,
          "sign-in/social",
          { provider: "google", callbackURL: "/" },
          headers,
        );
        expect(redirect.status, await redirect.clone().text()).toBe(200);
        const { url } = (await redirect.json()) as { url: string };
        expect(new URL(url).hostname).toBe("accounts.google.com");
      } finally {
        await stopProcessTree(server.process);
      }
    },
    3 * MINUTES,
  );

  authIt(
    "production with no usable client-IP source does not start: a spoofable x-forwarded-for is never the fallback",
    async () => {
      // The local .env names x-forwarded-for; a real deployment has nothing until someone chooses.
      expect(readFileSync(join(app, ".env"), "utf8")).toMatch(/^AUTH_IP_HEADER=x-forwarded-for$/m);
      // Empty values win over the .env file (Next only fills variables that aren't set). "*" is set but not an
      // address: Better Auth would drop it with a warning and trust a single x-forwarded-for value again.
      // The secrets: Better Auth refuses its public default only when NODE_ENV is "production" at runtime.
      // Plain HTTP outside localhost: the session cookie would lose Secure.
      for (const [overrides, reason] of [
        [{ AUTH_IP_HEADER: "", TRUSTED_PROXIES: "" }, "AUTH_IP_HEADER or"],
        [{ AUTH_IP_HEADER: "", TRUSTED_PROXIES: "*" }, "TRUSTED_PROXIES accepts"],
        [{ BETTER_AUTH_SECRET: "", NODE_ENV: "staging" }, "BETTER_AUTH_SECRET"],
        [{ BETTER_AUTH_SECRET: "better-auth-secret-12345678901234567890", NODE_ENV: "staging" }, "BETTER_AUTH_SECRET"],
        [{ BETTER_AUTH_URL: "http://app.example.com" }, "BETTER_AUTH_URL must be"],
        // The .env's x-forwarded-for on a server (public https URL) without TRUSTED_PROXIES: spoofable per request.
        [{ BETTER_AUTH_URL: "https://app.example.com" }, "AUTH_IP_HEADER=x-forwarded-for needs TRUSTED_PROXIES"],
      ] as const) {
        const port = await freePort();
        const server = startNext(port, { BETTER_AUTH_URL: `http://127.0.0.1:${port}`, ...overrides });
        try {
          const code = await exitCode(server.process, 60_000);
          // Exited, and with an error: still "running" means it started anyway.
          expect(
            typeof code === "number" && code !== 0,
            `${JSON.stringify(overrides)}: ${code}\nnext start output:\n${server.log()}`,
          ).toBe(true);
          expect(server.log()).toContain(reason);
          expect(await portIsFree(port)).toBe(true);
        } finally {
          await stopProcessTree(server.process);
        }
      }
    },
    3 * MINUTES,
  );

  authIt(
    "TEST or NODE_ENV=test at runtime leaves the origin checks on: no cross-site sign-up, no foreign callbackURL",
    async () => {
      const port = await freePort();
      const base = `http://127.0.0.1:${port}`;
      // Better Auth's own default skips origin/CSRF checks whenever TEST is set (even "0") or NODE_ENV is "test".
      const server = startNext(port, { BETTER_AUTH_URL: base, TEST: "0", NODE_ENV: "test" });
      try {
        await waitForPage(`${base}/`, 60_000).catch((error: Error) => {
          throw new Error(`${error.message}\nnext start output:\n${server.log()}`);
        });
        const email = `forge-${randomBytes(4).toString("hex")}@example.com`;
        const body = { name: "Forge Test", email, password: "long password 1" };
        const foreign = await authPost(base, "sign-up/email", body, { origin: "https://evil.example" });
        expect(foreign.status, `${await foreign.clone().text()}\n${server.log()}`).toBe(403);
        const redirect = await authPost(base, "sign-up/email", { ...body, callbackURL: "https://evil.example/steal" });
        expect(redirect.status, await redirect.clone().text()).toBe(403);
        expect(await redirect.text()).toContain("Invalid callbackURL");
      } finally {
        await stopProcessTree(server.process);
      }
    },
    3 * MINUTES,
  );

  authIt(
    "TRUSTED_PROXIES alone: each client gets its own limit from x-forwarded-for, whatever NODE_ENV says at runtime",
    async () => {
      const port = await freePort();
      const proxied = `http://127.0.0.1:${port}`;
      // NODE_ENV=staging at runtime used to turn Better Auth's rate limiting off (it read the runtime value).
      const server = startNext(port, {
        BETTER_AUTH_URL: proxied,
        AUTH_IP_HEADER: "",
        TRUSTED_PROXIES: "10.0.0.5",
        NODE_ENV: "staging",
      });
      try {
        await waitForPage(`${proxied}/`, 60_000).catch((error: Error) => {
          throw new Error(`${error.message}\nnext start output:\n${server.log()}`);
        });
        // No proxy runs here: the test sends what a proxy at 10.0.0.5 would forward ("<client>, 10.0.0.5"). A client
        // reaching this port directly could send the same header, which is why the README says the proxy must be the
        // only way to reach the app.
        const attempt = (client: string) =>
          authPost(
            proxied,
            "sign-in/email",
            { email: "nobody@example.com", password: "not the password" },
            { "x-forwarded-for": `${client}, 10.0.0.5` },
          );
        const client = `198.51.100.${1 + ((randomBytes(1)[0] ?? 0) % 250)}`;
        const statuses: number[] = [];
        for (let i = 0; i < 5; i++) statuses.push((await attempt(client)).status);
        expect(statuses, server.log()).toContain(429);
        // Another client through the same proxy is not locked out by the first one.
        expect((await attempt(`198.51.100.${(Number(client.split(".")[3]) % 250) + 2}`)).status).toBe(401);
      } finally {
        await stopProcessTree(server.process);
      }
    },
    3 * MINUTES,
  );

  // Better Auth reads x-forwarded-for by default: only a client IP from AUTH_IP_HEADER proves auth.ts wires it.
  authIt(
    "AUTH_IP_HEADER=x-real-ip: the limit follows x-real-ip, whatever x-forwarded-for says",
    async () => {
      const port = await freePort();
      const base = `http://127.0.0.1:${port}`;
      const server = startNext(port, { BETTER_AUTH_URL: base, AUTH_IP_HEADER: "x-real-ip", TRUSTED_PROXIES: "" });
      try {
        await waitForPage(`${base}/`, 60_000).catch((error: Error) => {
          throw new Error(`${error.message}\nnext start output:\n${server.log()}`);
        });
        const attempt = (realIp: string, forwarded: string) =>
          authPost(
            base,
            "sign-in/email",
            { email: "nobody@example.com", password: "not the password" },
            { "x-real-ip": realIp, "x-forwarded-for": forwarded },
          );
        const octet = 1 + ((randomBytes(1)[0] ?? 0) % 250);
        const client = `192.0.2.${octet}`;
        // A new x-forwarded-for on every attempt does not reset the limit of a fixed x-real-ip.
        const statuses: number[] = [];
        for (let i = 0; i < 5; i++) statuses.push((await attempt(client, `198.18.2.${1 + i}`)).status);
        expect(statuses, server.log()).toContain(429);
        // Another x-real-ip, with the x-forwarded-for of the locked-out attempts, is a client of its own.
        expect((await attempt(`192.0.2.${(octet % 250) + 2}`, "198.18.2.1")).status).toBe(401);
      } finally {
        await stopProcessTree(server.process);
      }
    },
    3 * MINUTES,
  );
}
