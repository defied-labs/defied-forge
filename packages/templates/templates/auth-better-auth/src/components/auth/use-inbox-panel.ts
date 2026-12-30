"use client";

import type { PendingEmail } from "./use-pending-email";
import { useResendVerification } from "./use-resend-verification";

/** The email goes between `before` and `after`. */
const COPY = {
  "signed-up": {
    title: "Check your inbox",
    // Sign-up answers the same when the address already has an account, and mails nothing: said to everyone.
    before: "If",
    after: " doesn't have an account yet, we sent it a link. Open it and sign in to verify your address.",
    hint: "Nothing after a few minutes? Check your spam folder, or sign in: if the address isn't verified yet, you can ask for a new link there. An account not verified within 24 hours is deleted.",
    back: "Use another email",
  },
  unverified: {
    title: "Verify your email",
    before: "You can sign in once you've verified",
    after: ". Open the link we sent there and sign in from it, or ask for a new one.",
    hint: "Nothing in your inbox? Check your spam folder.",
    back: "Back to sign in",
  },
  "password-reset": {
    title: "Check your inbox",
    // As for sign-up: the server answers the same for an address without an account.
    before: "If",
    after: " has an account, we sent it a link to choose a new password. It works once, for an hour.",
    hint: "Nothing after a few minutes? Check your spam folder. We limit how many emails we send to one address.",
    back: "Use another email",
  },
} as const;

// The server never says whether it sent one (src/lib/auth.ts): it skips an address past its limit.
const REQUESTED =
  "Request received. A new link should arrive in a few minutes. We limit how many we send: if you've asked several times, use the latest one.";

/** Shown under `next dev` only (NODE_ENV is fixed at build time). */
const DEV_HINT =
  process.env.NODE_ENV === "development"
    ? "Development: without RESEND_API_KEY no email is sent. The link is in the terminal running the dev server."
    : null;

/** Everything the "check your inbox" panel does; inbox-panel.tsx only draws it with your UI library. */
export function useInboxPanel({ email, reason }: PendingEmail) {
  const { status, error, resend } = useResendVerification();
  const copy = { ...COPY[reason], devHint: DEV_HINT };

  return {
    copy,
    // Only after a refused sign-in, which proves the password. Right after a sign-up the address may already have an
    // unverified account someone else made: a link to it is no use without that account's password.
    canResend: reason === "unverified",
    sending: status === "sending",
    message: status === "sent" ? REQUESTED : error,
    failed: status === "error",
    resend: () => resend(email),
  };
}
