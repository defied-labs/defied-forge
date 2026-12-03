/**
 * OAuth sign-in. GitHub and Google are wired in, each enabled only when both its client ID and secret are set
 * (see "Sign in with GitHub or Google" in the README). Without them the app offers email and password only.
 */
export type OAuthProvider = "github" | "google";

type Credentials = { clientId: string; clientSecret: string };

function credentials(clientId: string | undefined, clientSecret: string | undefined): Credentials | undefined {
  return clientId && clientSecret ? { clientId, clientSecret } : undefined;
}

/** Read per call, at request time: the build has no secrets, and changing .env needs only a restart. */
function configured(): Partial<Record<OAuthProvider, Credentials>> {
  const providers = {
    github: credentials(process.env.GITHUB_CLIENT_ID, process.env.GITHUB_CLIENT_SECRET),
    google: credentials(process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_CLIENT_SECRET),
  };
  return Object.fromEntries(Object.entries(providers).filter(([, value]) => value !== undefined));
}

/** Better Auth's `socialProviders`: only the configured ones. */
export const socialProviders = configured;

/** The providers to offer on the sign-in and sign-up pages. */
export function enabledProviders(): OAuthProvider[] {
  return Object.keys(configured()) as OAuthProvider[];
}
