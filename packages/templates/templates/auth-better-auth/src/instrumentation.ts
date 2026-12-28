// Next calls register() once when the server starts. In production a missing or unusable auth setting stops
// `next start` (and the standalone server.js) here, with the reason, instead of failing on the first page that uses auth.
// Exiting is deliberate: Next only logs an error thrown here and keeps serving a broken app.
// A development build (`next build --debug-prerender`) stops here too, unless debugged locally
// (ALLOW_DEVELOPMENT_BUILD=1 with BETTER_AUTH_URL on http://localhost).
// Under next dev it stops unless the dev server listens on loopback only, and holds the loopback address Next isn't
// on so another local process can't take it (lib/dev-loopback).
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
    // next dev: loopback only, and the other loopback address (::1 or 127.0.0.1) held and forwarded (lib/dev-loopback).
    if (process.env.__NEXT_DEV_SERVER === "1") {
      const { devLoopbackProblem } = await import("./lib/dev-loopback");
      const problem = await devLoopbackProblem(Number(process.env.PORT));
      if (problem) {
        console.error(problem);
        process.exit(1);
      }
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
