import { verifyJWT } from "better-auth/crypto";

/**
 * Verifying an email takes two proofs in one request: the emailed link (the mailbox) and the account's password (the
 * account). The link alone isn't enough, because anyone can register your address with a password of their own: opening
 * the link would verify an account they can sign in to.
 */

/** Whose email the link verifies. */
export type LinkClaims = Readonly<{ email: string; userId: string }>;

/** What verifying needs from Better Auth's context (`ctx.context` in a hook). */
type AuthContext = Readonly<{
  secret: string;
  password: { verify: (input: { hash: string; password: string }) => Promise<boolean> };
  internalAdapter: {
    findUserByEmail: (
      email: string,
      options: { includeAccounts: boolean },
    ) => Promise<{
      user: { id: string; emailVerified: boolean };
      accounts: { providerId: string; password?: string | null }[];
    } | null>;
    updateUser: (userId: string, data: { emailVerified: boolean }) => Promise<unknown>;
  };
}>;

/** Reads the token of a verification link: undefined when it is forged, expired or made for something else. */
export async function linkClaims(token: string, secret: string): Promise<LinkClaims | undefined> {
  const claims = await verifyJWT<Record<string, unknown>>(token, secret);
  // `updateTo`: Better Auth's tokens for changing an address, not for verifying one.
  if (!claims || claims.updateTo !== undefined) return undefined;
  const { email, userId } = claims;
  return typeof email === "string" && typeof userId === "string" ? { email, userId } : undefined;
}

/**
 * Runs before a sign-in that carries a link's token: marks the email verified when the token is for that very account
 * and the password is right. Otherwise it changes nothing, and Better Auth answers the sign-in as it would without it.
 */
export async function verifyOnSignIn(context: AuthContext, token: string, body: unknown): Promise<void> {
  const { email, password } = (body ?? {}) as Record<string, unknown>;
  if (typeof email !== "string" || typeof password !== "string") return;
  const claims = await linkClaims(token, context.secret);
  if (!claims || claims.email !== email.toLowerCase()) return;
  const found = await context.internalAdapter.findUserByEmail(claims.email, { includeAccounts: true });
  // The id too: the account may have been deleted, and the address registered again by someone else.
  if (!found || found.user.id !== claims.userId || found.user.emailVerified) return;
  const hash = found.accounts.find(({ providerId }) => providerId === "credential")?.password;
  if (!hash || !(await context.password.verify({ hash, password }))) return;
  await context.internalAdapter.updateUser(found.user.id, { emailVerified: true });
}
