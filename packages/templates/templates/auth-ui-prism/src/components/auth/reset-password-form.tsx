"use client";

import Link from "next/link";
import { AUTH_LINK, AuthPanel } from "@/components/auth/auth-panel";
import { type ResetPasswordFormProps, useResetPassword } from "@/components/auth/use-reset-password";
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

/** Sets the new password, from the link in the email. */
export function ResetPasswordForm({ token }: ResetPasswordFormProps) {
  const { error, busy, linkFailed, onSubmit } = useResetPassword(token);

  if (linkFailed) {
    return (
      <AuthPanel
        title="This link can't be used"
        footer={
          <Link href="/forgot-password" className={`text-prism-sm ${AUTH_LINK}`}>
            Get a new link
          </Link>
        }
      >
        <p>It has expired or was already used: each link works once, for an hour.</p>
      </AuthPanel>
    );
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-prism-4 py-prism-12">
      <Card variant="outlined">
        <CardHeader>
          <CardTitle level={1}>Choose a new password</CardTitle>
          <CardDescription>This signs you out on every device.</CardDescription>
        </CardHeader>
        {/* method="post": submitted before hydration, the browser would otherwise put the field in the URL. */}
        <form method="post" onSubmit={onSubmit}>
          <CardContent className="flex flex-col gap-prism-4">
            <Field invalid={error !== null}>
              <FieldLabel>New password</FieldLabel>
              <Input name="password" type="password" autoComplete="new-password" minLength={8} required />
              {error ? <FieldError>{error}</FieldError> : null}
            </Field>
          </CardContent>
          <CardFooter className="flex flex-col items-start gap-prism-4">
            <Button type="submit" loading={busy}>
              Change password
            </Button>
            <Link href="/sign-in" className={`text-prism-sm ${AUTH_LINK}`}>
              Back to sign in
            </Link>
          </CardFooter>
        </form>
      </Card>
    </main>
  );
}
