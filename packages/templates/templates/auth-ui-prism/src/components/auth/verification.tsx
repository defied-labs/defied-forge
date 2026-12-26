"use client";

import Link from "next/link";
import type { PendingVerification } from "@/components/auth/use-pending-verification";
import { useVerificationPanel } from "@/components/auth/use-verification-panel";
import { Button, Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui";
import { VERIFICATION_NOTICE, type VerificationResult } from "@/lib/email/verification-result";

const LINK =
  "rounded-prism-sm text-prism-link underline focus-visible:[outline:var(--prism-focus-ring-width)_solid_var(--prism-color-ring)] focus-visible:[outline-offset:var(--prism-focus-ring-offset)]";

type PanelProps = Readonly<{ pending: PendingVerification; onBack: () => void }>;

/** In place of the form while an email waits to be verified: what to do, and after a refused sign-in a button for a new link. */
export function VerificationPanel({ pending, onBack }: PanelProps) {
  const { copy, heading, canResend, sending, message, failed, resend } = useVerificationPanel(pending);

  return (
    // Not centred like the form: the resend message would push its button away from the pointer.
    <main className="mx-auto flex min-h-dvh max-w-md flex-col px-prism-4 pt-[15dvh] pb-prism-12">
      <Card variant="outlined">
        <CardHeader>
          <CardTitle level={1} ref={heading} tabIndex={-1} className="outline-none">
            {copy.title}
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-prism-3">
          <p>
            {copy.before} <strong className="wrap-anywhere">{pending.email}</strong>
            {copy.after}
          </p>
          <p className="text-prism-muted-fg">{copy.hint}</p>
          {copy.devHint ? <p className="text-prism-muted-fg">{copy.devHint}</p> : null}
        </CardContent>
        <CardFooter className="flex flex-col items-start gap-prism-4">
          {canResend ? (
            <div>
              <Button variant="outline" loading={sending} onClick={resend}>
                Send a new link
              </Button>
              {/* Always rendered: screen readers announce text that changes in it, not a region that appears with it. */}
              <p
                aria-live="polite"
                className={`text-prism-sm not-empty:mt-prism-3 ${failed ? "text-prism-danger-fg" : "text-prism-fg"}`}
              >
                {message}
              </p>
            </div>
          ) : null}
          <p className="flex flex-wrap gap-x-prism-4 gap-y-prism-2 text-prism-sm">
            {pending.reason === "signed-up" ? (
              <Link href="/sign-in" className={LINK}>
                Sign in
              </Link>
            ) : null}
            <button type="button" onClick={onBack} className={`cursor-pointer ${LINK}`}>
              {copy.back}
            </button>
          </p>
        </CardFooter>
      </Card>
    </main>
  );
}

/** On the sign-in page, after opening a verification link: verified, or why not. */
export function VerificationNotice({ result }: Readonly<{ result: VerificationResult }>) {
  const colors =
    result === "verified"
      ? "border-prism-success-border bg-prism-success-bg text-prism-success-fg"
      : "border-prism-warning-border bg-prism-warning-bg text-prism-warning-fg";
  return (
    <p role="status" className={`rounded-prism-md border px-prism-3 py-prism-2 text-prism-sm ${colors}`}>
      {VERIFICATION_NOTICE[result]}
    </p>
  );
}
