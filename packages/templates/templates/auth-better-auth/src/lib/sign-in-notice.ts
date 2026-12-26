/**
 * What the sign-in page says when another page or an emailed link sent you there: a verification link lands on
 * /sign-in?verified=1, with &error=<code> when it failed, a changed password on /sign-in?reset=1.
 */
export type SignInNotice = "verified" | "expired" | "invalid" | "password-changed";

/** A new verification link needs the account's password: signing in offers it (use-inbox-panel.ts). */
export const SIGN_IN_NOTICE: Readonly<Record<SignInNotice, string>> = {
  verified: "Your email is verified. Sign in to continue.",
  expired: "That link has expired. Sign in to get a new one.",
  invalid: "That link isn't valid. Sign in to get a new one.",
  "password-changed": "Your password is changed and every device is signed out. Sign in with the new one.",
};

/**
 * Reads the page's query. Anyone can write that URL, so its text is never shown: only Better Auth's code for an
 * expired link is told apart, and every other error is "invalid".
 */
export function signInNotice(query: Readonly<Record<string, string | string[] | undefined>>): SignInNotice | undefined {
  if (query.reset === "1") return "password-changed";
  if (query.verified !== "1") return undefined;
  if (query.error === undefined) return "verified";
  return query.error === "TOKEN_EXPIRED" ? "expired" : "invalid";
}
