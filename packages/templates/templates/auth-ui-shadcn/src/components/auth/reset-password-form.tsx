"use client";

import { LoaderCircleIcon } from "lucide-react";
import Link from "next/link";
import { useId } from "react";
import { AUTH_LINK, AuthPanel } from "@/components/auth/auth-panel";
import { type ResetPasswordFormProps, useResetPassword } from "@/components/auth/use-reset-password";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/** Sets the new password, from the link in the email. */
export function ResetPasswordForm({ token }: ResetPasswordFormProps) {
  const { error, busy, linkFailed, onSubmit } = useResetPassword(token);
  const id = useId();

  if (linkFailed) {
    return (
      <AuthPanel
        title="This link can't be used"
        footer={
          <Link href="/forgot-password" className={`text-sm ${AUTH_LINK}`}>
            Get a new link
          </Link>
        }
      >
        <p>It has expired or was already used: each link works once, for an hour.</p>
      </AuthPanel>
    );
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-4 py-12">
      <Card>
        <CardHeader>
          <CardTitle>
            <h1 className="text-2xl">Choose a new password</h1>
          </CardTitle>
          <CardDescription>This signs you out on every device.</CardDescription>
        </CardHeader>
        {/* method="post": submitted before hydration, the browser would otherwise put the field in the URL. */}
        <form method="post" onSubmit={onSubmit} className="flex flex-col gap-6">
          <CardContent className="flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <Label htmlFor={`${id}-password`}>New password</Label>
              <Input
                id={`${id}-password`}
                name="password"
                type="password"
                autoComplete="new-password"
                minLength={8}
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
              Change password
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
