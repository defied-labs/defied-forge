/**
 * How this app sends email. Resend when RESEND_API_KEY is set (one HTTPS request, no SDK), otherwise the server log:
 * fine on your machine, and the fallback in production too (with a warning at startup, src/instrumentation.ts).
 * To use another provider, add a sender here and pick it in emailSender().
 */

export type Email = Readonly<{ to: string; subject: string; html: string; text: string }>;
export type Sender = (email: Email) => Promise<void>;
type Log = (line: string) => void;
/** process.env, or the variables this module reads (an index signature: process.env declares no keys). */
type EmailEnv = Readonly<{ RESEND_API_KEY?: string; EMAIL_FROM?: string; [key: string]: string | undefined }>;

const RESEND_URL = "https://api.resend.com/emails";
const TIMEOUT_MS = 10_000;
/** One address, bare or with a display name: `hello@app.example.com` or `App <hello@app.example.com>`. */
const SENDER = /^(?:[^<>@,\r\n]+ <[^<>@\s,]+@[^<>@\s,]+\.[^<>@\s,]+>|[^<>@\s,]+@[^<>@\s,]+\.[^<>@\s,]+)$/;

const resendKey = (env: EmailEnv) => env.RESEND_API_KEY?.trim() ?? "";

/** Prints the message, links included: anyone who can read this log can follow them. */
export function consoleSender(log: Log = console.info): Sender {
  return async ({ to, subject, text }) => {
    log(`Email to ${to} (RESEND_API_KEY not set, so printed here): ${subject}\n${text}`);
  };
}

/** Resend's REST API (https://resend.com/docs/api-reference/emails/send-email). */
export function resendSender(
  { apiKey, from }: Readonly<{ apiKey: string; from: string }>,
  fetcher: typeof fetch = fetch,
): Sender {
  return async ({ to, subject, html, text }) => {
    const response = await fetcher(RESEND_URL, {
      method: "POST",
      headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
      body: JSON.stringify({ from, to: [to], subject, html, text }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    // The status only: Resend's error body can echo the message, links included.
    if (!response.ok) throw new Error(`Resend answered ${response.status}`);
  };
}

/** The sender the environment asks for, read on each send (so tests and restarts pick up changes). */
export function emailSender(env: EmailEnv = process.env, fetcher: typeof fetch = fetch, log?: Log): Sender {
  const apiKey = resendKey(env);
  return apiKey ? resendSender({ apiKey, from: env.EMAIL_FROM?.trim() ?? "" }, fetcher) : consoleSender(log);
}

/**
 * Sends `email` and never throws: auth endpoints call this, and an error there would answer differently for an
 * existing account (which gets an email) than for an unknown one. A failure is logged, without the message's text.
 */
export async function sendEmail(email: Email, sender: Sender = emailSender(), log: Log = console.error): Promise<void> {
  try {
    await sender(email);
  } catch (error) {
    log(`Couldn't send "${email.subject}" to ${email.to}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/** Production checks (src/lib/auth-env.ts): with a Resend key, EMAIL_FROM must be one sender address. */
export function emailEnvProblems(env: EmailEnv): string[] {
  if (!resendKey(env)) return [];
  const from = env.EMAIL_FROM?.trim() ?? "";
  return SENDER.test(from)
    ? []
    : [
        "EMAIL_FROM must be one sender address on a domain verified in Resend (hello@yourdomain.com or App <hello@yourdomain.com>) when RESEND_API_KEY is set.",
      ];
}

/** Whether emails leave this server; without a provider they are printed to its log. */
export const sendsEmail = (env: EmailEnv = process.env): boolean => resendKey(env) !== "";

/** What src/instrumentation.ts prints at startup about email, if anything. */
export function emailNotice(env: EmailEnv, production: boolean): string | undefined {
  if (resendKey(env)) return undefined;
  return production
    ? "RESEND_API_KEY isn't set: verification links are printed to this server log instead of emailed. Anyone who can read the log can use them to verify an account they registered with someone else's address. Password reset links are printed only when BETTER_AUTH_URL is on localhost, otherwise not sent at all. Set RESEND_API_KEY and EMAIL_FROM (README, Email)."
    : "Emails (verification and password reset links) are printed to this log: RESEND_API_KEY isn't set.";
}
