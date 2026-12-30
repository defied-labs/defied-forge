import { linkEmail } from "./link-email";
import type { Email } from "./send-email";

/** Where a reset link lands: this page with ?token=..., or ?error=INVALID_TOKEN when it is expired or used. */
const RESET_PAGE = "/reset-password";

/**
 * Better Auth's reset link, always to the app's reset page. Whoever asks for a link can name another page of the app
 * (redirectTo), or none (an error page): with the limit per address, 3 such requests would leave its owner without a
 * link that works.
 */
export function resetLink(betterAuthUrl: string): string {
  const link = new URL(betterAuthUrl);
  link.searchParams.set("callbackURL", RESET_PAGE);
  return link.href;
}

/** The "choose a new password" message, sent from /forgot-password. */
export function passwordResetEmail(to: string, url: string): Email {
  return linkEmail({
    to,
    subject: "Choose a new password",
    intro: "Open this link to choose a new password:",
    url,
    outro:
      "The link works once and expires in 1 hour. If you didn't ask for it, ignore this email: your password stays the same.",
  });
}
