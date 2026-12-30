import { vi } from "vitest";
import type { AuthApp } from "./app.ts";

/** What GitHub hands over at the end of the flow, as sent. */
export const GITHUB_TOKENS = { access_token: "github-access", refresh_token: "github-refresh", id_token: "github-id" };

type GitHubUser = Readonly<{ email: string; name?: string; avatar_url?: string; verified?: boolean }>;

/** GitHub's three endpoints, for one user whose email it says is verified, unless `verified` is false. */
export function stubGitHub({ email, name = "Owner", avatar_url, verified = true }: GitHubUser) {
  vi.stubGlobal("fetch", async (input: string | URL | Request) => {
    const { pathname } = new URL(input instanceof Request ? input.url : input);
    if (pathname === "/login/oauth/access_token") return Response.json({ ...GITHUB_TOKENS, token_type: "bearer" });
    if (pathname === "/user") return Response.json({ id: 7, login: "owner", name, email, avatar_url });
    if (pathname === "/user/emails") return Response.json([{ email, primary: true, verified }]);
    throw new Error(`Unexpected request to ${pathname}`);
  });
}

/** The GitHub flow as a browser runs it; where it lands. */
export async function signInWithGitHub(app: AuthApp) {
  const start = await app.post("sign-in/social", { provider: "github", callbackURL: "/" });
  const state = new URL(((await start.json()) as { url: string }).url).searchParams.get("state");
  const cookie = start.headers.getSetCookie().map((each) => each.split(";")[0]);
  return app.get(`/api/auth/callback/github?code=c&state=${state}`, { cookie: cookie.join("; ") });
}
