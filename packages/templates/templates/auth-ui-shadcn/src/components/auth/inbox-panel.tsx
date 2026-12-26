"use client";

import { LoaderCircleIcon } from "lucide-react";
import Link from "next/link";
import { AUTH_LINK, AuthPanel } from "@/components/auth/auth-panel";
import { useInboxPanel } from "@/components/auth/use-inbox-panel";
import type { PendingEmail } from "@/components/auth/use-pending-email";
import { Button } from "@/components/ui/button";

type Props = Readonly<{ pending: PendingEmail; onBack: () => void }>;

/** In place of a form once a link was emailed: what to do, and after a refused sign-in a button for a new link. */
export function InboxPanel({ pending, onBack }: Props) {
  const { copy, canResend, sending, message, failed, resend } = useInboxPanel(pending);

  return (
    <AuthPanel
      title={copy.title}
      footer={
        <>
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
            {pending.reason !== "unverified" ? (
              <Link href="/sign-in" className={AUTH_LINK}>
                Sign in
              </Link>
            ) : null}
            <button type="button" onClick={onBack} className={`cursor-pointer ${AUTH_LINK}`}>
              {copy.back}
            </button>
          </p>
        </>
      }
    >
      <p>
        {copy.before} <strong className="wrap-anywhere">{pending.email}</strong>
        {copy.after}
      </p>
      <p className="text-muted-foreground">{copy.hint}</p>
      {copy.devHint ? <p className="text-muted-foreground">{copy.devHint}</p> : null}
    </AuthPanel>
  );
}
