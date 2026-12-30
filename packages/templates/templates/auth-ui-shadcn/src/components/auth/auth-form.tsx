"use client";

import { LoaderCircleIcon } from "lucide-react";
import Link from "next/link";
import { useId } from "react";
import { AuthNotice } from "@/components/auth/auth-notice";
import { AUTH_LINK } from "@/components/auth/auth-panel";
import { InboxPanel } from "@/components/auth/inbox-panel";
import { type AuthFormProps, PROVIDER_LABELS, useAuthForm } from "@/components/auth/use-auth-form";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function AuthForm({ mode, providers, notice, verificationToken }: AuthFormProps) {
  const { copy, error, busy, pendingEmail, lastEmail, emailField, startOver, onSocial, onSubmit } = useAuthForm(
    mode,
    verificationToken,
  );
  const invalid = error !== null;
  // Unique per form: a page can hold two (a dialog and the page), and labels and the error must point at their own.
  const id = useId();
  const field = (name: string) => `${id}-${name}`;

  if (pendingEmail) {
    return <InboxPanel pending={pendingEmail} onBack={startOver} />;
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-4 py-12">
      <Card>
        <CardHeader>
          <CardTitle>
            <h1 className="text-2xl">{copy.title}</h1>
          </CardTitle>
          <CardDescription>{copy.description}</CardDescription>
        </CardHeader>
        {/* Out of date once a sign-in or sign-up was tried from here. */}
        {notice && lastEmail === null ? (
          <CardContent>
            <AuthNotice notice={notice} />
          </CardContent>
        ) : null}
        {providers.length > 0 ? (
          <CardContent className="flex flex-col gap-2">
            {providers.map((provider) => (
              <Button
                key={provider}
                type="button"
                variant="outline"
                aria-busy={busy === provider || undefined}
                aria-disabled={busy === provider || undefined}
                disabled={busy !== null && busy !== provider}
                className="aria-busy:cursor-wait aria-busy:hover:bg-background aria-busy:hover:text-foreground dark:aria-busy:hover:bg-input/30"
                onClick={() => onSocial(provider)}
              >
                {busy === provider ? <LoaderCircleIcon className="animate-spin" aria-hidden="true" /> : null}
                Continue with {PROVIDER_LABELS[provider]}
              </Button>
            ))}
            <p className="text-center text-muted-foreground text-sm">or with your email</p>
          </CardContent>
        ) : null}
        {/* method="post": submitted before hydration, the browser would otherwise put the password in the URL. */}
        <form method="post" onSubmit={onSubmit} className="flex flex-col gap-6">
          <CardContent className="flex flex-col gap-4">
            {mode === "sign-up" ? (
              <div className="flex flex-col gap-2">
                <Label htmlFor={field("name")}>Name</Label>
                <Input id={field("name")} name="name" autoComplete="name" required />
              </div>
            ) : null}
            <div className="flex flex-col gap-2">
              <Label htmlFor={field("email")}>Email</Label>
              <Input
                ref={emailField}
                id={field("email")}
                name="email"
                type="email"
                defaultValue={lastEmail ?? ""}
                autoComplete="email"
                required
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor={field("password")}>Password</Label>
              <Input
                id={field("password")}
                name="password"
                type="password"
                autoComplete={mode === "sign-up" ? "new-password" : "current-password"}
                minLength={8}
                required
                aria-invalid={invalid}
                aria-describedby={invalid ? field("password-error") : undefined}
              />
              {invalid ? (
                <p id={field("password-error")} role="alert" className="text-destructive text-sm">
                  {error}
                </p>
              ) : null}
            </div>
          </CardContent>
          {/* Stacked: a spinner appearing in the button must not reflow the footer (and move the centred card). */}
          <CardFooter className="flex flex-col items-start gap-4">
            {/* Busy: still focusable (aria-disabled, not disabled), so keyboard focus stays here. */}
            <Button
              type="submit"
              aria-busy={busy === "email" || undefined}
              aria-disabled={busy === "email" || undefined}
              disabled={busy !== null && busy !== "email"}
              className="aria-busy:cursor-wait aria-busy:hover:bg-primary"
            >
              {busy === "email" ? <LoaderCircleIcon className="animate-spin" aria-hidden="true" /> : null}
              {copy.submit}
            </Button>
            {mode === "sign-in" ? (
              <Link href="/forgot-password" className={`text-sm ${AUTH_LINK}`}>
                Forgot your password?
              </Link>
            ) : null}
            <p className="text-muted-foreground text-sm">
              {copy.switchText}{" "}
              <Link href={copy.switchHref} className={AUTH_LINK}>
                {copy.switchLabel}
              </Link>
            </p>
          </CardFooter>
        </form>
      </Card>
    </main>
  );
}
