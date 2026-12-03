"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  Field,
  FieldError,
  FieldLabel,
  Input,
} from "@/components/ui";
import { authClient } from "@/lib/auth-client";
import type { OAuthProvider } from "@/lib/oauth";

const PROVIDER_LABELS: Record<OAuthProvider, string> = { github: "GitHub", google: "Google" };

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

type AuthFormProps = Readonly<{
  mode: keyof typeof COPY;
  /** OAuth providers configured on the server (src/lib/oauth.ts); empty means email and password only. */
  providers: readonly OAuthProvider[];
}>;

export function AuthForm({ mode, providers }: AuthFormProps) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const copy = COPY[mode];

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
    const { error: failure } =
      mode === "sign-up"
        ? await authClient.signUp.email({ name: String(form.get("name") ?? ""), email, password })
        : await authClient.signIn.email({ email, password });
    setPending(false);
    if (failure) {
      setError(failure.message ?? "Something went wrong. Try again.");
      return;
    }
    router.push("/");
    router.refresh();
  };

  return (
    <Card variant="outlined">
      <CardHeader>
        <CardTitle level={1}>{copy.title}</CardTitle>
        <CardDescription>{copy.description}</CardDescription>
      </CardHeader>
      {providers.length > 0 ? (
        <CardContent className="flex flex-col gap-prism-2">
          {providers.map((provider) => (
            <Button
              key={provider}
              type="button"
              variant="outline"
              disabled={pending}
              onClick={() => onSocial(provider)}
            >
              Continue with {PROVIDER_LABELS[provider]}
            </Button>
          ))}
          <p className="text-center text-prism-sm text-prism-muted-fg">or with your email</p>
        </CardContent>
      ) : null}
      <form onSubmit={onSubmit}>
        <CardContent className="flex flex-col gap-prism-4">
          {mode === "sign-up" ? (
            <Field>
              <FieldLabel>Name</FieldLabel>
              <Input name="name" autoComplete="name" required />
            </Field>
          ) : null}
          <Field>
            <FieldLabel>Email</FieldLabel>
            <Input name="email" type="email" autoComplete="email" required />
          </Field>
          <Field invalid={error !== null}>
            <FieldLabel>Password</FieldLabel>
            <Input
              name="password"
              type="password"
              autoComplete={mode === "sign-up" ? "new-password" : "current-password"}
              minLength={8}
              required
            />
            {error ? <FieldError>{error}</FieldError> : null}
          </Field>
        </CardContent>
        <CardFooter className="flex flex-wrap items-center justify-between gap-prism-4">
          <Button type="submit" loading={pending}>
            {copy.submit}
          </Button>
          <p className="text-prism-sm text-prism-muted-fg">
            {copy.switchText}{" "}
            <Link href={copy.switchHref} className="text-prism-link underline">
              {copy.switchLabel}
            </Link>
          </p>
        </CardFooter>
      </form>
    </Card>
  );
}
