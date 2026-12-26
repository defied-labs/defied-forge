import { linkEmail } from "./link-email";
import type { Email } from "./send-email";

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
