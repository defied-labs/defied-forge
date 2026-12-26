"use client";

import Link from "next/link";
import { AUTH_LINK } from "@/components/auth/auth-panel";
import { InboxPanel } from "@/components/auth/inbox-panel";
import { useForgotPassword } from "@/components/auth/use-forgot-password";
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

/** Asks for a link to choose a new password. */
export function ForgotPasswordForm() {
  const { error, busy, pendingEmail, lastEmail, emailField, startOver, onSubmit } = useForgotPassword();

  if (pendingEmail) {
    return <InboxPanel pending={pendingEmail} onBack={startOver} />;
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-prism-4 py-prism-12">
      <Card variant="outlined">
        <CardHeader>
          <CardTitle level={1}>Forgot your password?</CardTitle>
          <CardDescription>Enter your email and we&apos;ll send you a link to choose a new one.</CardDescription>
        </CardHeader>
        {/* method="post": submitted before hydration, the browser would otherwise put the field in the URL. */}
        <form method="post" onSubmit={onSubmit}>
          <CardContent className="flex flex-col gap-prism-4">
            <Field invalid={error !== null}>
              <FieldLabel>Email</FieldLabel>
              <Input
                name="email"
                ref={emailField}
                type="email"
                defaultValue={lastEmail ?? ""}
                autoComplete="email"
                required
              />
              {error ? <FieldError>{error}</FieldError> : null}
            </Field>
          </CardContent>
          <CardFooter className="flex flex-col items-start gap-prism-4">
            <Button type="submit" loading={busy}>
              Send the link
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
