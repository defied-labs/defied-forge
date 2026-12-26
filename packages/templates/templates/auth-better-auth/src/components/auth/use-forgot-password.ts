"use client";

import { type FormEvent, useRef, useState } from "react";
import { authClient } from "@/lib/auth-client";
import { usePendingEmail } from "./use-pending-email";

/** Where a reset link lands: this page with ?token=..., or ?error=INVALID_TOKEN when it is expired or used. */
const RESET_URL = "/reset-password";

/** Everything the "forgot your password" form does; forgot-password-form.tsx only draws it with your UI library. */
export function useForgotPassword() {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { pendingEmail, lastEmail, emailField, waitFor, startOver } = usePendingEmail();
  // The busy button stays focusable (not disabled): Enter or a second click must be ignored here.
  const running = useRef(false);

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (running.current) return;
    running.current = true;
    const email = String(new FormData(event.currentTarget).get("email") ?? "");
    setBusy(true);
    setError(null);
    try {
      const { error: failure } = await authClient.requestPasswordReset({ email, redirectTo: RESET_URL });
      // The same answer whether or not the address has an account.
      if (!failure) {
        waitFor({ email, reason: "password-reset" });
      } else {
        setError(
          failure.status === 429
            ? "Too many links requested. Wait a few minutes, then try again."
            : (failure.message ?? "Couldn't send the link. Try again."),
        );
      }
    } catch {
      setError("Couldn't reach the server. Check your connection and try again."); // The request never completed.
    }
    running.current = false;
    setBusy(false);
  };

  return { error, busy, pendingEmail, lastEmail, emailField, startOver, onSubmit };
}
