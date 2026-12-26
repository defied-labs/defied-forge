"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useRef, useState } from "react";
import { authClient } from "@/lib/auth-client";

/** From the page's query: undefined when the link was expired, already used, or not a reset link at all. */
export type ResetPasswordFormProps = Readonly<{ token: string | undefined }>;

/** Everything the "choose a new password" form does; reset-password-form.tsx only draws it with your UI library. */
export function useResetPassword(token: string | undefined) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [linkFailed, setLinkFailed] = useState(!token);
  // The busy button stays focusable (not disabled): Enter or a second click must be ignored here.
  const running = useRef(false);

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (running.current) return;
    running.current = true;
    const newPassword = String(new FormData(event.currentTarget).get("password") ?? "");
    setBusy(true);
    setError(null);
    try {
      const { error: failure } = await authClient.resetPassword({ newPassword, token });
      if (!failure) {
        // Leaving: stay busy. replace(): the used link doesn't stay in the history.
        router.replace("/sign-in?reset=1");
        return;
      }
      // Expired or used since the page opened (in another tab), or its account is gone.
      if (failure.code === "INVALID_TOKEN" || failure.code === "USER_NOT_FOUND") setLinkFailed(true);
      else setError(failure.message ?? "Couldn't change the password. Try again.");
    } catch {
      setError("Couldn't reach the server. Check your connection and try again."); // The request never completed.
    }
    running.current = false;
    setBusy(false);
  };

  return { error, busy, linkFailed, onSubmit };
}
