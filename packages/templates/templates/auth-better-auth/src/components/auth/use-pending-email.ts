"use client";

import { useEffect, useRef, useState } from "react";

/**
 * A link the user has to open before going on. "signed-up": it verifies their email, with a sign-in. "unverified": so does this one, a
 * sign-in was refused without it (src/lib/auth.ts). "password-reset": it leads to /reset-password. The form gives way
 * to the inbox panel.
 */
export type PendingEmail = Readonly<{ email: string; reason: "signed-up" | "unverified" | "password-reset" }>;

/** The email a link was sent to, and the way back to the form. */
export function usePendingEmail() {
  const [pendingEmail, setPendingEmail] = useState<PendingEmail | null>(null);
  const emailField = useRef<HTMLInputElement>(null);
  // Kept for the form when it comes back; until then, no email has been waited for.
  const [lastEmail, setLastEmail] = useState<string | null>(null);
  const [returning, setReturning] = useState(false);

  // The button that brings the form back goes away with the panel: focus the email field, or it falls to <body>.
  useEffect(() => {
    if (returning) emailField.current?.focus();
  }, [returning]);

  const waitFor = (pending: PendingEmail) => {
    setPendingEmail(pending);
    setLastEmail(pending.email);
    setReturning(false);
  };
  const startOver = () => {
    setPendingEmail(null);
    setReturning(true);
  };

  return { pendingEmail, lastEmail, emailField, waitFor, startOver };
}
