/**
 * Better Auth `databaseHooks`: a `before` hook returns `{ data }`, which is merged over the row about to be written.
 * OAuth sign-ins write the provider's profile and tokens directly, without the sign-up/update-user endpoints and
 * their 422 checks (src/lib/auth.ts), so these run on every write.
 * Each returns only the fields it changes: every update hook gets the original data and the results are merged in
 * order, so returning the whole input would put back what an earlier hook (a plugin's) removed or rewrote.
 */

/**
 * Longest name, image URL and email stored: sign-up and update-user refuse longer ones (422). 254 is the longest
 * address mail servers accept; Better Auth's own check has no limit, and the email is also copied into OAuth state.
 */
export const PROFILE_LIMITS = { name: 100, image: 2048, email: 254 } as const;
/** Longest User-Agent kept in a session row: real browsers send under 300 characters. */
export const USER_AGENT_MAX = 512;

// Any row or partial update: Better Auth's own types, or plugins' extra fields.
type AccountData = { idToken?: string | null; [field: string]: unknown };
type UserData = { name?: string | null; image?: string | null; [field: string]: unknown };
type SessionData = { userAgent?: string | null; [field: string]: unknown };
const PROFILE_PATHS = new Set(["/sign-up/email", "/update-user"]);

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

/** A session's User-Agent cut to 512 characters (the header has no limit, and session rows are kept). */
export function cappedSession(session: SessionData): { data: { userAgent?: string } } {
  const { userAgent } = session;
  if (typeof userAgent !== "string" || userAgent.length <= USER_AGENT_MAX) return { data: {} };
  return { data: { userAgent: cut(userAgent, USER_AGENT_MAX) } };
}

/**
 * Sign-up and update-user: the first field that isn't text or is over its limit, as the 422 message, or undefined.
 * Better Auth checks no type on update-user: an object would reach the database. `image: null` removes the image.
 */
export function profileProblem(path: string, body: unknown): string | undefined {
  if (!PROFILE_PATHS.has(path) || typeof body !== "object" || body === null) return undefined;
  const fields = body as Record<string, unknown>;
  if (fields.name !== undefined && typeof fields.name !== "string") return "name must be text.";
  if (fields.image !== undefined && fields.image !== null && typeof fields.image !== "string")
    return "image must be text.";
  for (const [field, max] of Object.entries(PROFILE_LIMITS)) {
    const value = fields[field];
    if (typeof value === "string" && value.length > max) return `${field} is longer than ${max} characters.`;
  }
  return undefined;
}

/** Largest JSON body, in bytes, accepted to start an OAuth flow: the app's own pages send well under 200. */
export const OAUTH_START_MAX_BODY = 4096;
const OAUTH_START_PATHS = new Set(["/sign-in/social", "/link-social"]);

/**
 * Starting an OAuth flow stores the request (callback URLs, scopes, additionalData) in a verification row for 10
 * minutes, and /sign-in/social needs no account: unlimited, one request could fill the database by megabytes.
 * additionalData is refused (the app never sends it), and the whole body is capped. The reason, or undefined.
 */
export function oauthStartProblem(path: string, body: unknown): string | undefined {
  if (!OAUTH_START_PATHS.has(path) || body === undefined || body === null) return undefined;
  if (typeof body === "object" && "additionalData" in body) return "additionalData is not accepted.";
  return jsonBytes(body) > OAUTH_START_MAX_BODY ? "The request is too large." : undefined;
}

/** Size of `value` as UTF-8 JSON (what gets stored); Infinity when it is nested too deep to serialize. */
function jsonBytes(value: unknown): number {
  try {
    return new TextEncoder().encode(JSON.stringify(value)).length;
  } catch {
    return Number.POSITIVE_INFINITY;
  }
}
