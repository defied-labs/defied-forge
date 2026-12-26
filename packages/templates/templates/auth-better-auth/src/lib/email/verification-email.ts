import { linkEmail } from "./link-email";
import type { Email } from "./send-email";

/** The "verify your email" message, sent at sign-up and from the "send a new link" button. */
export function verificationEmail(to: string, url: string): Email {
  return linkEmail({
    to,
    subject: "Verify your email address",
    intro: "Open this link to verify your email address, then sign in:",
    url,
    outro: "The link expires in 1 hour. If you didn't create an account, ignore this email.",
  });
}
