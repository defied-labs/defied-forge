"use client";

import { useEffect, useRef, useState } from "react";

/**
 * An email/password account signs in only once its email is verified (src/lib/auth.ts). "signed-up": the link was
 * just sent. "unverified": a sign-in was refused for that. Either way the form gives way to the verification panel.
 */
export type PendingVerification = Readonly<{ email: string; reason: "signed-up" | "unverified" }>;

/** The email waiting to be verified, and the way back to the form. */
export function usePendingVerification() {
  const [pendingVerification, setPendingVerification] = useState<PendingVerification | null>(null);
  const emailField = useRef<HTMLInputElement>(null);
  // Kept for the form when it comes back; until then, no email has been waited for.
  const [lastEmail, setLastEmail] = useState<string | null>(null);
  const [returning, setReturning] = useState(false);

  // The button that brings the form back goes away with the panel: focus the email field, or it falls to <body>.
  useEffect(() => {
    if (returning) emailField.current?.focus();
  }, [returning]);

  const waitFor = (pending: PendingVerification) => {
    setPendingVerification(pending);
    setLastEmail(pending.email);
    setReturning(false);
  };
  const startOver = () => {
    setPendingVerification(null);
    setReturning(true);
  };

  return { pendingVerification, lastEmail, emailField, waitFor, startOver };
}
