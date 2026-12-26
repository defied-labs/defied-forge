"use client";

import { LoaderCircleIcon } from "lucide-react";
import Link from "next/link";
import type { PendingVerification } from "@/components/auth/use-pending-verification";
import { useVerificationPanel } from "@/components/auth/use-verification-panel";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { VERIFICATION_NOTICE, type VerificationResult } from "@/lib/email/verification-result";

const LINK =
  "rounded-sm text-primary underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

type PanelProps = Readonly<{ pending: PendingVerification; onBack: () => void }>;

/** In place of the form while an email waits to be verified: what to do, and after a refused sign-in a button for a new link. */
export function VerificationPanel({ pending, onBack }: PanelProps) {
  const { copy, heading, canResend, sending, message, failed, resend } = useVerificationPanel(pending);

  return (
    // Not centred like the form: the resend message would push its button away from the pointer.
    <main className="mx-auto flex min-h-dvh max-w-md flex-col px-4 pt-[15dvh] pb-12">
      <Card>
        <CardHeader className="gap-0">
          <CardTitle>
            <h1 ref={heading} tabIndex={-1} className="text-2xl outline-none">
              {copy.title}
            </h1>
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm">
          <p>
            {copy.before} <strong className="wrap-anywhere">{pending.email}</strong>
            {copy.after}
          </p>
          <p className="text-muted-foreground">{copy.hint}</p>
          {copy.devHint ? <p className="text-muted-foreground">{copy.devHint}</p> : null}
        </CardContent>
        <CardFooter className="flex flex-col items-start gap-4">
          {canResend ? (
            <div>
              {/* Busy: still focusable (aria-disabled, not disabled), so keyboard focus stays here. */}
              <Button
                type="button"
                variant="outline"
                aria-busy={sending || undefined}
                aria-disabled={sending || undefined}
                className="aria-busy:cursor-wait aria-busy:hover:bg-background aria-busy:hover:text-foreground dark:aria-busy:hover:bg-input/30"
                onClick={resend}
              >
                {sending ? <LoaderCircleIcon className="animate-spin" aria-hidden="true" /> : null}
                Send a new link
              </Button>
              {/* Always rendered: screen readers announce text that changes in it, not a region that appears with it. */}
              <p
                aria-live="polite"
                className={`text-sm not-empty:mt-3 ${failed ? "text-destructive" : "text-foreground"}`}
              >
                {message}
              </p>
            </div>
          ) : null}
          <p className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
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
  const colors = result === "verified" ? "bg-muted text-foreground" : "border-destructive/50 text-destructive";
  return (
    <p role="status" className={`rounded-md border px-3 py-2 text-sm ${colors}`}>
      {VERIFICATION_NOTICE[result]}
    </p>
  );
}
