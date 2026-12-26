"use client";

import { useEffect, useRef } from "react";
import type { PendingVerification } from "./use-pending-verification";
import { useResendVerification } from "./use-resend-verification";

/** The email goes between `before` and `after`. */
const COPY = {
  "signed-up": {
    title: "Check your inbox",
    // Sign-up answers the same when the address already has an account, and mails nothing: said to everyone.
    before: "If",
    after: " doesn't have an account yet, we sent it a link. Open it to verify your address, then sign in.",
    hint: "Nothing after a few minutes? Check your spam folder, or sign in: if the address isn't verified yet, you can ask for a new link there.",
    back: "Use another email",
  },
  unverified: {
    title: "Verify your email",
    before: "You can sign in once you've verified",
    after: ". Open the link we sent there, or ask for a new one.",
    hint: "Nothing in your inbox? Check your spam folder.",
    back: "Back to sign in",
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

/** Everything the "check your inbox" panel does; verification.tsx only draws it with your UI library. */
export function useVerificationPanel({ email, reason }: PendingVerification) {
  const { status, error, resend } = useResendVerification();
  const copy = { ...COPY[reason], devHint: DEV_HINT };
  const heading = useRef<HTMLHeadingElement>(null);

  // The panel replaced the form and its focused button: move focus here, so screen readers read it out.
  useEffect(() => {
    heading.current?.focus();
  }, []);

  return {
    copy,
    heading,
    // Never right after a sign-up: the address may have an unverified account someone else made, with their own
    // password. A new link would have its owner verify that account for them. A refused sign-in proves the password.
    canResend: reason === "unverified",
    sending: status === "sending",
    message: status === "sent" ? REQUESTED : error,
    failed: status === "error",
    resend: () => resend(email),
  };
}
