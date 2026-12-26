/** How a verification link went: it lands on /sign-in?verified=1, with &error=<code> when it failed. */
export type VerificationResult = "verified" | "expired" | "invalid";

/** What the sign-in page says. A new link needs the account's password: signing in offers it (use-verification-panel.ts). */
export const VERIFICATION_NOTICE: Readonly<Record<VerificationResult, string>> = {
  verified: "Your email is verified. Sign in to continue.",
  expired: "That link has expired. Sign in to get a new one.",
  invalid: "That link isn't valid. Sign in to get a new one.",
};

/**
 * Reads the page's query. Anyone can write that URL, so its text is never shown: only Better Auth's code for an
 * expired link is told apart, and every other error is "invalid".
 */
export function verificationResult(
  query: Readonly<Record<string, string | string[] | undefined>>,
): VerificationResult | undefined {
  if (query.verified !== "1") return undefined;
  if (query.error === undefined) return "verified";
  return query.error === "TOKEN_EXPIRED" ? "expired" : "invalid";
}
