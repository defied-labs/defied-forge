"use client";

import Link from "next/link";
import { AUTH_LINK, AuthPanel } from "@/components/auth/auth-panel";
import { useInboxPanel } from "@/components/auth/use-inbox-panel";
import type { PendingEmail } from "@/components/auth/use-pending-email";
import { Button } from "@/components/ui";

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
      <p className="text-prism-muted-fg">{copy.hint}</p>
      {copy.devHint ? <p className="text-prism-muted-fg">{copy.devHint}</p> : null}
    </AuthPanel>
  );
}
