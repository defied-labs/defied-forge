"use client";

import type { ReactNode } from "react";
import { usePanelHeading } from "@/components/auth/use-panel-heading";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";

/** Text links and link-like buttons in the auth pages. */
export const AUTH_LINK =
  "rounded-sm text-primary underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

type Props = Readonly<{ title: string; children: ReactNode; footer: ReactNode }>;

/** The card that replaces an auth form: a title that takes focus, text, and what to do next. */
export function AuthPanel({ title, children, footer }: Props) {
  const heading = usePanelHeading();

  return (
    // Not centred like the form: a message appearing in it would push its buttons away from the pointer.
    <main className="mx-auto flex min-h-dvh max-w-md flex-col px-4 pt-[15dvh] pb-12">
      <Card>
        <CardHeader className="gap-0">
          <CardTitle>
            <h1 ref={heading} tabIndex={-1} className="text-2xl outline-none">
              {title}
            </h1>
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm">{children}</CardContent>
        <CardFooter className="flex flex-col items-start gap-4">{footer}</CardFooter>
      </Card>
    </main>
  );
}
