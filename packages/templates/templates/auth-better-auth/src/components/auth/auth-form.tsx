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

export function AuthForm({ mode }: Readonly<{ mode: keyof typeof COPY }>) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const copy = COPY[mode];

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
