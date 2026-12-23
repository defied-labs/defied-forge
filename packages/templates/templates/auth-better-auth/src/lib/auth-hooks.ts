/**
 * Better Auth `databaseHooks`: a `before` hook returns `{ data }`, which is merged over the row about to be written.
 * OAuth sign-ins write the provider's profile and tokens directly, without the sign-up/update-user endpoints and
 * their 422 checks (src/lib/auth.ts), so these run on every write.
 * Each returns only the fields it changes: every update hook gets the original data and the results are merged in
 * order, so returning the whole input would put back what an earlier hook (a plugin's) removed or rewrote.
 */

/** Longest name and image URL stored (sign-up and update-user refuse longer ones with 422). */
export const PROFILE_LIMITS = { name: 100, image: 2048 } as const;

// Any row or partial update: Better Auth's own types, or plugins' extra fields.
type AccountData = { idToken?: string | null; [field: string]: unknown };
type UserData = { name?: string | null; image?: string | null; [field: string]: unknown };

/**
 * Never store the provider's ID token: unlike the access and refresh tokens Better Auth doesn't encrypt it, so a
 * database dump would hand out a signed identity assertion with the user's email. The cost: Google's profile lookup
 * (`auth.api.accountInfo`, /account-info) needs it and fails for Google accounts; this app doesn't call it.
 */
export function withoutIdToken(_account: AccountData): { data: { idToken: null } } {
  return { data: { idToken: null } };
}

/** Cuts to `max` UTF-16 units without splitting a character made of two (an emoji). */
function cut(text: string, max: number): string {
  const head = text.slice(0, max);
  return /[\uD800-\uDBFF]$/.test(head) ? head.slice(0, -1) : head;
}

/**
 * A profile from GitHub or Google within the limits: the name cut to 100 characters, an image URL over 2048 dropped
 * (a cut URL is a broken one). Fields the write doesn't set stay unset.
 */
export function cappedProfile(user: UserData): { data: { name?: string; image?: null } } {
  const longName = typeof user.name === "string" && user.name.length > PROFILE_LIMITS.name;
  const longImage = typeof user.image === "string" && user.image.length > PROFILE_LIMITS.image;
  return {
    data: {
      ...(longName ? { name: cut(user.name as string, PROFILE_LIMITS.name) } : {}),
      ...(longImage ? { image: null } : {}),
    },
  };
}
