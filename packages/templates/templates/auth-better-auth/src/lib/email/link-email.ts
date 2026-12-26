import type { Email } from "./send-email";

const escapeHtml = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

type LinkEmail = Readonly<{ to: string; subject: string; intro: string; url: string; outro: string }>;

/**
 * An email that is one link. Only the link comes from the request (Better Auth builds it from BETTER_AUTH_URL); the
 * user's name isn't used, so nothing a stranger types at sign-up ends up in someone's inbox.
 */
export function linkEmail({ to, subject, intro, url, outro }: LinkEmail): Email {
  const link = escapeHtml(url);
  return {
    to,
    subject,
    text: `${intro}\n\n${url}\n\n${outro}`,
    html: `<p>${escapeHtml(intro)}</p><p><a href="${link}">${link}</a></p><p>${escapeHtml(outro)}</p>`,
  };
}
