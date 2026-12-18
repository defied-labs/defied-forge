// Next calls register() once when the server starts. In production a missing or unusable auth setting stops
// `next start` (and the standalone server.js) here, with the reason, instead of failing on the first page that uses auth.
// Exiting is deliberate: Next only logs an error thrown here and keeps serving a broken app.
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { assertAuthEnv } = await import("./lib/auth-env");
    try {
      assertAuthEnv();
    } catch (error) {
      console.error(error instanceof Error ? error.message : error);
      process.exit(1);
    }
  }
}
