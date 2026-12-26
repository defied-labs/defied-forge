"use client";

import { LoaderCircleIcon } from "lucide-react";
import Link from "next/link";
import { useId } from "react";
import { AUTH_LINK } from "@/components/auth/auth-panel";
import { InboxPanel } from "@/components/auth/inbox-panel";
import { useForgotPassword } from "@/components/auth/use-forgot-password";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/** Asks for a link to choose a new password. */
export function ForgotPasswordForm() {
  const { error, busy, pendingEmail, lastEmail, emailField, startOver, onSubmit } = useForgotPassword();
  const id = useId();

  if (pendingEmail) {
    return <InboxPanel pending={pendingEmail} onBack={startOver} />;
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-4 py-12">
      <Card>
        <CardHeader>
          <CardTitle>
            <h1 className="text-2xl">Forgot your password?</h1>
          </CardTitle>
          <CardDescription>Enter your email and we&apos;ll send you a link to choose a new one.</CardDescription>
        </CardHeader>
        {/* method="post": submitted before hydration, the browser would otherwise put the field in the URL. */}
        <form method="post" onSubmit={onSubmit} className="flex flex-col gap-6">
          <CardContent className="flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <Label htmlFor={`${id}-email`}>Email</Label>
              <Input
                id={`${id}-email`}
                name="email"
                ref={emailField}
                type="email"
                defaultValue={lastEmail ?? ""}
                autoComplete="email"
                required
                aria-invalid={error !== null}
                aria-describedby={error ? `${id}-error` : undefined}
              />
              {error ? (
                <p id={`${id}-error`} role="alert" className="text-destructive text-sm">
                  {error}
                </p>
              ) : null}
            </div>
          </CardContent>
          <CardFooter className="flex flex-col items-start gap-4">
            {/* Busy: still focusable (aria-disabled, not disabled), so keyboard focus stays here. */}
            <Button
              type="submit"
              aria-busy={busy || undefined}
              aria-disabled={busy || undefined}
              className="aria-busy:cursor-wait aria-busy:hover:bg-primary"
            >
              {busy ? <LoaderCircleIcon className="animate-spin" aria-hidden="true" /> : null}
              Send the link
            </Button>
            <Link href="/sign-in" className={`text-sm ${AUTH_LINK}`}>
              Back to sign in
            </Link>
          </CardFooter>
        </form>
      </Card>
    </main>
  );
}
