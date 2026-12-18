// Next calls register() once when the server starts. In production a missing or unusable auth setting stops
// `next start` (and the standalone server.js) here, with the reason, instead of failing on the first page that uses auth.
// Exiting is deliberate: Next only logs an error thrown here and keeps serving a broken app.
// In development it says which OAuth callback URLs to allow when the dev server isn't on BETTER_AUTH_URL's port.
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { assertAuthEnv, devOAuthNotice } = await import("./lib/auth-env");
    const { enabledProviders } = await import("./lib/oauth");
    try {
      assertAuthEnv();
    } catch (error) {
      console.error(error instanceof Error ? error.message : error);
      process.exit(1);
    }
    const notice = devOAuthNotice(enabledProviders());
    if (notice) console.info(notice);
  }
}
