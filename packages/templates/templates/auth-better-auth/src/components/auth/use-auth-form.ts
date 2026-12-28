"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useRef, useState } from "react";
import { authClient } from "@/lib/auth-client";
import type { OAuthProvider } from "@/lib/oauth";
import type { SignInNotice } from "@/lib/sign-in-notice";
import { VERIFICATION_HEADER } from "@/lib/verification-link";
import { usePendingEmail } from "./use-pending-email";

export const PROVIDER_LABELS: Record<OAuthProvider, string> = { github: "GitHub", google: "Google" };

const COPY = {
  "sign-in": {
    title: "Sign in",
    description: "Welcome back.",
    submit: "Sign in",
    switchText: "No account yet?",
    switchLabel: "Create one",
    switchHref: "/sign-up",
  },
  "sign-up": {
    title: "Create an account",
    description: "Email and password, stored in your own database.",
    submit: "Create account",
    switchText: "Already have an account?",
    switchLabel: "Sign in",
    switchHref: "/sign-in",
  },
} as const;

export type AuthMode = keyof typeof COPY;

export type AuthFormProps = Readonly<{
  mode: AuthMode;
  /** OAuth providers configured on the server (src/lib/oauth.ts); empty means email and password only. */
  providers: readonly OAuthProvider[];
  /** What to say about how you got here (src/lib/sign-in-notice.ts). */
  notice?: SignInNotice;
  /** From an emailed link: signing in with it verifies the email (src/lib/verify-on-sign-in.ts). */
  verificationToken?: string;
}>;

/** Everything the sign-in/up form does; auth-form.tsx only draws it with your UI library. */
export function useAuthForm(mode: AuthMode, verificationToken?: string) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  // What is running: an email sign-in/up or an OAuth redirect. The forms mark that button busy, disable the others.
  const [busy, setBusy] = useState<"email" | OAuthProvider | null>(null);
  const { pendingEmail, lastEmail, emailField, waitFor, startOver } = usePendingEmail();
  // One request at a time for the whole form. The busy button stays focusable (not disabled), so
  // Enter or a second click, even during an OAuth redirect, must be ignored here.
  const running = useRef(false);

  // Sends the browser to the provider; it comes back to /api/auth/callback/<provider>, then to the home page.
  const onSocial = async (provider: OAuthProvider) => {
    if (running.current) return;
    running.current = true;
    setBusy(provider);
    setError(null);
    const fallback = `Couldn't continue with ${PROVIDER_LABELS[provider]}. Try again.`;
    try {
      const { error: failure } = await authClient.signIn.social({ provider, callbackURL: "/" });
      // On success the browser is already leaving for the provider: stay busy.
      if (!failure) {
        return;
      }
      setError(failure.message ?? fallback);
    } catch {
      setError(fallback); // Network failure: the request never reached the server.
    }
    running.current = false;
    setBusy(null);
  };

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (running.current) return;
    running.current = true;
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email") ?? "");
    const password = String(form.get("password") ?? "");
    setBusy("email");
    setError(null);
    try {
      const { error: failure } =
        mode === "sign-up"
          ? await authClient.signUp.email({
              name: String(form.get("name") ?? ""),
              email,
              password,
            })
          : await authClient.signIn.email(
              { email, password },
              verificationToken ? { headers: { [VERIFICATION_HEADER]: verificationToken } } : undefined,
            );
      // Signed up: not signed in until the link is opened. The same answer for an email that already has an account.
      if (!failure && mode === "sign-up") {
        waitFor({ email, reason: "signed-up" });
      } else if (!failure) {
        // Signed in: the page is leaving for "/", so stay busy (a second submit would sign in again).
        router.push("/");
        router.refresh();
        return;
      } else if (failure.code === "EMAIL_NOT_VERIFIED") {
        waitFor({ email, reason: "unverified" });
      } else {
        setError(failure.message ?? "Something went wrong. Try again.");
      }
    } catch {
      setError("Couldn't reach the server. Check your connection and try again."); // The request never completed.
    }
    running.current = false;
    setBusy(null);
  };

  return { copy: COPY[mode], error, busy, pendingEmail, lastEmail, emailField, startOver, onSocial, onSubmit };
}
