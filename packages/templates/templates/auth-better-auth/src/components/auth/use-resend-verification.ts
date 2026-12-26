"use client";

import { useRef, useState } from "react";
import { authClient } from "@/lib/auth-client";
import { VERIFIED_URL } from "./use-auth-form";

// Better Auth refuses these only when this browser has a session (signed in meanwhile, in another tab).
const REFUSED: Readonly<Record<string, string>> = {
  EMAIL_ALREADY_VERIFIED: "This email is already verified. Go back and sign in.",
  EMAIL_MISMATCH: "You're signed in with another account. Sign out first, then try again.",
};

export type ResendStatus = "idle" | "sending" | "sent" | "error";

/**
 * The "send a new link" button's logic; the UI library only draws it. The server answers the same whether or not
 * the address has an unverified account, and allows 3 resends per 10 minutes per client (src/lib/auth.ts).
 */
export function useResendVerification() {
  const [status, setStatus] = useState<ResendStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  // One request at a time: a double click must not use up two of the 3 resends.
  const running = useRef(false);

  const resend = async (email: string) => {
    if (running.current) return;
    running.current = true;
    setStatus("sending");
    setError(null);
    try {
      const { error: failure } = await authClient.sendVerificationEmail({ email, callbackURL: VERIFIED_URL });
      if (!failure) {
        setStatus("sent");
      } else {
        setStatus("error");
        setError(
          failure.status === 429
            ? "Too many links requested. Wait a few minutes, then try again."
            : (REFUSED[failure.code ?? ""] ?? failure.message ?? "Couldn't send the link. Try again."),
        );
      }
    } catch {
      setStatus("error");
      setError("Couldn't reach the server. Check your connection and try again."); // The request never completed.
    }
    running.current = false;
  };

  return { status, error, resend };
}
