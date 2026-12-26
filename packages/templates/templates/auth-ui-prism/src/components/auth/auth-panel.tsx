"use client";

import type { ReactNode } from "react";
import { usePanelHeading } from "@/components/auth/use-panel-heading";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui";

/** Text links and link-like buttons in the auth pages. */
export const AUTH_LINK =
  "rounded-prism-sm text-prism-link underline focus-visible:[outline:var(--prism-focus-ring-width)_solid_var(--prism-color-ring)] focus-visible:[outline-offset:var(--prism-focus-ring-offset)]";

type Props = Readonly<{ title: string; children: ReactNode; footer: ReactNode }>;

/** The card that replaces an auth form: a title that takes focus, text, and what to do next. */
export function AuthPanel({ title, children, footer }: Props) {
  const heading = usePanelHeading();

  return (
    // Not centred like the form: a message appearing in it would push its buttons away from the pointer.
    <main className="mx-auto flex min-h-dvh max-w-md flex-col px-prism-4 pt-[15dvh] pb-prism-12">
      <Card variant="outlined">
        <CardHeader>
          <CardTitle level={1} ref={heading} tabIndex={-1} className="outline-none">
            {title}
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-prism-3">{children}</CardContent>
        <CardFooter className="flex flex-col items-start gap-prism-4">{footer}</CardFooter>
      </Card>
    </main>
  );
}
