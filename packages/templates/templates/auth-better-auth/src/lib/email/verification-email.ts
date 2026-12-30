import { linkEmail } from "./link-email";
import type { Email } from "./send-email";

/** The "verify your email" message, sent at sign-up and from the "send a new link" button. */
export function verificationEmail(to: string, url: string): Email {
  return linkEmail({
    to,
    subject: "Verify your email address",
    intro: "Open this link and sign in with your password to verify your email address:",
    url,
    outro:
      "The link expires in 1 hour, and an account that isn't verified within 24 hours is deleted. If you didn't create one, ignore this email.",
  });
}
