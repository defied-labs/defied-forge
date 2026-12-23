import { afterEach, describe, expect, it, vi } from "vitest";
// The generated app's own module (copied verbatim into every auth project), tested as it ships.
import { enabledProviders, socialProviders } from "../templates/auth-better-auth/src/lib/oauth";

/**
 * A provider with half its credentials would make Better Auth start an OAuth flow that can only fail (or, with `||`
 * instead of `&&`, send an empty secret). Each one is on only with both values, read per call.
 */
describe("OAuth providers (generated src/lib/oauth.ts)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  const set = (env: Record<string, string | undefined>) => {
    for (const name of ["GITHUB_CLIENT_ID", "GITHUB_CLIENT_SECRET", "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"])
      vi.stubEnv(name, env[name]);
  };

  it.each([
    ["neither", {}, []],
    ["the ID only", { GITHUB_CLIENT_ID: "id" }, []],
    ["the secret only", { GITHUB_CLIENT_SECRET: "secret" }, []],
    ["a blank secret", { GITHUB_CLIENT_ID: "id", GITHUB_CLIENT_SECRET: "" }, []],
    ["both", { GITHUB_CLIENT_ID: "id", GITHUB_CLIENT_SECRET: "secret" }, ["github"]],
  ])("GitHub with %s: %j", (_name, env, expected) => {
    set(env);
    expect(enabledProviders()).toEqual(expected);
  });

  it("passes each configured provider's own credentials, and only those", () => {
    set({ GITHUB_CLIENT_ID: "gh-id", GITHUB_CLIENT_SECRET: "gh-secret", GOOGLE_CLIENT_ID: "g-id" });
    expect(socialProviders()).toEqual({ github: { clientId: "gh-id", clientSecret: "gh-secret" } });
    set({ GOOGLE_CLIENT_ID: "g-id", GOOGLE_CLIENT_SECRET: "g-secret" });
    // Redirect flow only: no sign-in by posting a Google ID token (no state, no PKCE, optional nonce).
    expect(socialProviders()).toEqual({
      google: { clientId: "g-id", clientSecret: "g-secret", disableIdTokenSignIn: true },
    });
    expect(enabledProviders()).toEqual(["google"]);
  });
});
