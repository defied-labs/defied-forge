"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { authClient } from "@/lib/auth-client";
import type { OAuthProvider } from "@/lib/oauth";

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
}>;

/** Everything the sign-in/up form does; auth-form.tsx only draws it with your UI library. */
export function useAuthForm(mode: AuthMode) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  // Sends the browser to the provider; it comes back to /api/auth/callback/<provider>, then to the home page.
  const onSocial = async (provider: OAuthProvider) => {
    setPending(true);
    setError(null);
    const fallback = `Couldn't continue with ${PROVIDER_LABELS[provider]}. Try again.`;
    try {
      const { error: failure } = await authClient.signIn.social({ provider, callbackURL: "/" });
      // On success the browser is already leaving for the provider: stay pending.
      if (!failure) return;
      setError(failure.message ?? fallback);
    } catch {
      setError(fallback); // Network failure: the request never reached the server.
    }
    setPending(false);
  };

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email") ?? "");
    const password = String(form.get("password") ?? "");
    setPending(true);
    setError(null);
    try {
      const { error: failure } =
        mode === "sign-up"
          ? await authClient.signUp.email({ name: String(form.get("name") ?? ""), email, password })
          : await authClient.signIn.email({ email, password });
      if (failure) {
        setError(failure.message ?? "Something went wrong. Try again.");
        return;
      }
      router.push("/");
      router.refresh();
    } catch {
      setError("Couldn't reach the server. Check your connection and try again."); // The request never completed.
    } finally {
      setPending(false);
    }
  };

  return { copy: COPY[mode], error, pending, onSocial, onSubmit };
}
