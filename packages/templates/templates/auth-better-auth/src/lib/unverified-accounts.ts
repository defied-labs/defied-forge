// forge:slot unverified-db-imports-first
import { and, eq, exists, lte, ne, notExists, type SQL, sql } from "drizzle-orm";
// forge:slot unverified-db-imports

/**
 * An email/password account that nobody verified is deleted after 24 hours: anyone can register an address that isn't
 * theirs, and until then its owner can neither sign up nor sign in with GitHub or Google (only reset the password).
 * Never one that was used: no session, and no way in but its password (GitHub can report an unverified email too).
 * A table of yours that references `user` needs onDelete: "cascade", or an account with a row there can't be deleted.
 */
const EXPIRES_AFTER_MS = 24 * 60 * 60_000;
/** Most accounts one sweep deletes: it runs after a sign-up, and must stay short. */
const SWEEP_MAX = 20;

/** The accounts to delete, among those `only` selects. */
function expired(only?: SQL): SQL | undefined {
  const { account, session, user } = schema;
  const accounts = (ofKind: SQL) =>
    db
      .select({ id: account.id })
      .from(account)
      .where(and(eq(account.userId, user.id), ofKind));
  return and(
    only,
    eq(user.emailVerified, false),
    lte(user.createdAt, new Date(Date.now() - EXPIRES_AFTER_MS)),
    exists(accounts(eq(account.providerId, "credential"))),
    notExists(accounts(ne(account.providerId, "credential"))),
    notExists(db.select({ id: session.id }).from(session).where(eq(session.userId, user.id))),
  );
}

/** One statement checks and deletes: an email verified in the meantime keeps its account. Logged, never thrown. */
async function deleteExpired(only: SQL): Promise<void> {
  const { user, verification } = schema;
  try {
    // Its password goes with it (the foreign key cascades); its reset links hold the user's id as their value.
    const deleted = await db.delete(user).where(expired(only)).returning({ id: user.id });
    for (const { id } of deleted) await db.delete(verification).where(eq(verification.value, id));
  } catch (error) {
    logFailure(error);
  }
}

function logFailure(error: unknown): void {
  console.error(`Unverified account not deleted: ${error instanceof Error ? error.message : String(error)}`);
}

/** Deletes the account of `email` if it expired. Before anything that looks the address up. */
export async function dropExpiredAccount(email: unknown): Promise<void> {
  if (typeof email === "string") await deleteExpired(eq(schema.user.email, email.toLowerCase()));
}

/**
 * Deletes a few expired accounts, whatever their address: nobody may ever come back for theirs. One by one and in
 * random order, so accounts that can't be deleted never keep the others from their turn.
 */
export async function sweepExpiredAccounts(): Promise<void> {
  const { user } = schema;
  try {
    const candidates = db.select({ id: user.id }).from(user).where(expired());
    const found = await candidates.orderBy(sql`random()`).limit(SWEEP_MAX);
    for (const { id } of found) await deleteExpired(eq(user.id, id));
  } catch (error) {
    logFailure(error);
  }
}
