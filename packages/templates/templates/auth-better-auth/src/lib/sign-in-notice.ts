/**
 * What the sign-in page says when another page or an emailed link sent you there: a verification link is
 * /sign-in?verify=<token>, a changed password lands on /sign-in?reset=1.
 */
export type SignInNotice = "verify" | "link-failed" | "password-changed";

/** A new verification link needs the account's password: signing in offers it (use-inbox-panel.ts). */
export const SIGN_IN_NOTICE: Readonly<Record<SignInNotice, string>> = {
  // The second sentence is for someone whose address another person registered: that password isn't theirs.
  verify:
    "Sign in to verify your email. If your password isn't accepted, choose a new one with “Forgot your password?”: that verifies it too.",
  "link-failed":
    "That link has expired or isn't valid. Sign in to get a new one. If it's been more than 24 hours, the account was deleted: sign up again.",
  "password-changed": "Your password is changed and every device is signed out. Sign in with the new one.",
};

/** Reads the page's query. Anyone can write that URL, so its text is never shown. `linkWorks`: its token was checked. */
export function signInNotice(
  query: Readonly<Record<string, string | string[] | undefined>>,
  linkWorks: boolean,
): SignInNotice | undefined {
  if (query.reset === "1") return "password-changed";
  if (query.verify === undefined) return undefined;
  return linkWorks ? "verify" : "link-failed";
}
