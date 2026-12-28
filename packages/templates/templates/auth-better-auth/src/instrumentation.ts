// Next calls register() once when the server starts. In production a missing or unusable auth setting stops
// `next start` (and the standalone server.js) here, with the reason, instead of failing on the first page that uses auth.
// Exiting is deliberate: Next only logs an error thrown here and keeps serving a broken app.
// A development build (`next build --debug-prerender`) stops here too, unless debugged locally
// (ALLOW_DEVELOPMENT_BUILD=1 with BETTER_AUTH_URL on http://localhost).
// Under next dev it stops when the app's URL isn't on localhost.
// In development it says which OAuth callback URLs to allow when the dev server isn't on BETTER_AUTH_URL's port.
// It also says when emails go to this log, or nowhere (no RESEND_API_KEY).
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { assertAuthEnv, devOAuthNotice, isDevelopmentBuild, mayWriteLinks } = await import("./lib/auth-env");
    const { enabledProviders } = await import("./lib/oauth");
    const { emailNotice } = await import("./lib/email/send-email");
    try {
      assertAuthEnv();
    } catch (error) {
      console.error(error instanceof Error ? error.message : error);
      process.exit(1);
    }
    if (isDevelopmentBuild()) {
      console.warn(
        "ALLOW_DEVELOPMENT_BUILD=1: serving a development build, production auth checks off. Never deploy it.",
      );
    }
    const notice = devOAuthNotice(enabledProviders());
    if (notice) console.info(notice);
    // Without RESEND_API_KEY emails go to this log on your machine, and nowhere once deployed: said once at startup.
    const printed = mayWriteLinks();
    const email = emailNotice(process.env, printed);
    if (email) (printed ? console.info : console.warn)(email);
  }
}
