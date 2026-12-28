/**
 * The link that verifies an email leads to the sign-in page, and does nothing by itself: the email is verified when its
 * account's password is entered there (src/lib/verify-on-sign-in.ts). Shared by the server and the sign-in form.
 */

/** The request header in which the sign-in form sends the link's token. */
export const VERIFICATION_HEADER = "x-verification-token";

/** The link to email: /sign-in?verify=<token>, on the origin of the URL Better Auth made for its own endpoint. */
export function verificationLink(betterAuthUrl: string, token: string): string {
  const link = new URL("/sign-in", betterAuthUrl);
  link.searchParams.set("verify", token);
  return link.href;
}
