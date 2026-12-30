/**
 * OAuth sign-in. GitHub and Google are wired in, each enabled only when both its client ID and secret are set
 * (see "Sign in with GitHub or Google" in the README). Without them the app offers email and password only.
 */
export type OAuthProvider = "github" | "google";

type Credentials = { clientId: string; clientSecret: string };

function credentials(clientId: string | undefined, clientSecret: string | undefined): Credentials | undefined {
  return clientId && clientSecret ? { clientId, clientSecret } : undefined;
}

/**
 * Google through the redirect flow only. Its other way in, posting a Google ID token to /sign-in/social, skips the
 * state and PKCE checks that tie a sign-in to this browser, and its nonce is optional: an ID token for this client
 * ID that leaked (a log, a browser extension) would sign its owner in until it expires.
 */
function google(base: Credentials | undefined) {
  return base && { ...base, disableIdTokenSignIn: true };
}

/** Read per call, at request time: the build has no secrets, and changing .env needs only a restart. */
function configured(): Partial<Record<OAuthProvider, Credentials>> {
  const providers = {
    github: credentials(process.env.GITHUB_CLIENT_ID, process.env.GITHUB_CLIENT_SECRET),
    google: google(credentials(process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_CLIENT_SECRET)),
  };
  return Object.fromEntries(Object.entries(providers).filter(([, value]) => value !== undefined));
}

/**
 * Better Auth's `socialProviders`: only the configured ones. `beforeLookup` gets the profile's email before Better Auth
 * looks for an account with it.
 */
export function socialProviders(beforeLookup: (email: unknown) => Promise<void>) {
  const mapProfileToUser = async (profile: { email?: unknown }) => {
    await beforeLookup(profile.email);
    return {}; // Better Auth's own mapping, unchanged.
  };
  return Object.fromEntries(Object.entries(configured()).map(([id, base]) => [id, { ...base, mapProfileToUser }]));
}

/**
 * Better Auth's `user.validateUserInfo`: no new account for a GitHub/Google profile whose email the provider hasn't
 * verified. Anyone can put your address in theirs: the account would hold it, and their sign-in would still open it
 * after you took it back with a password reset. Accounts that exist keep signing in; linking has its own check.
 * A provider that never says "verified" (Spotify) gets no new users this way: exempt it only if you trust its emails.
 */
export function unverifiedProfile({
  user,
  source,
}: Readonly<{ user: { emailVerified?: boolean }; source: { method: string; action: string } }>) {
  if (source.method !== "oauth" || source.action !== "create-user" || user.emailVerified) return undefined;
  return {
    error: "email_not_verified",
    errorDescription: "The account you chose has an unverified email address. Verify it there, then sign in again.",
  };
}

/** The providers to offer on the sign-in and sign-up pages. */
export function enabledProviders(): OAuthProvider[] {
  return Object.keys(configured()) as OAuthProvider[];
}
