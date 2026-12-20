"use client";

import Link from "next/link";
import { type AuthFormProps, PROVIDER_LABELS, useAuthForm } from "@/components/auth/use-auth-form";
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

export function AuthForm({ mode, providers }: AuthFormProps) {
  const { copy, error, busy, onSocial, onSubmit } = useAuthForm(mode);

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-prism-4 py-prism-12">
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
                loading={busy === provider}
                disabled={busy !== null && busy !== provider}
                onClick={() => onSocial(provider)}
              >
                Continue with {PROVIDER_LABELS[provider]}
              </Button>
            ))}
            <p className="text-center text-prism-sm text-prism-muted-fg">or with your email</p>
          </CardContent>
        ) : null}
        {/* method="post": submitted before hydration, the browser would otherwise put the password in the URL. */}
        <form method="post" onSubmit={onSubmit}>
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
          {/* Stacked: a spinner appearing in the button must not reflow the footer (and move the centred card). */}
          <CardFooter className="flex flex-col items-start gap-prism-4">
            <Button type="submit" loading={busy === "email"} disabled={busy !== null && busy !== "email"}>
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
    </main>
  );
}
