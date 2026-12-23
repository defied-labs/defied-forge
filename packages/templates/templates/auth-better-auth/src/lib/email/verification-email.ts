import type { Email } from "./send-email";

const escapeHtml = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

/**
 * The "verify your email" message. Only the link comes from the request (Better Auth builds it from BETTER_AUTH_URL);
 * the user's name isn't used, so nothing a stranger types at sign-up ends up in someone's inbox.
 */
export function verificationEmail(to: string, url: string): Email {
  const link = escapeHtml(url);
  return {
    to,
    subject: "Verify your email address",
    text: `Open this link to verify your email address and sign in:\n\n${url}\n\nThe link expires in 1 hour. If you didn't create an account, ignore this email.`,
    html: `<p>Open this link to verify your email address and sign in:</p><p><a href="${link}">${link}</a></p><p>The link expires in 1 hour. If you didn't create an account, ignore this email.</p>`,
  };
}
