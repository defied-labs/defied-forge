"use client";

import { LoaderCircleIcon } from "lucide-react";
import { toast } from "sonner";
import { useSignOut } from "@/components/auth/use-sign-out";
import { Button } from "@/components/ui/button";

export function SignOutButton() {
  const { pending, signOut } = useSignOut((message) => toast.error("Couldn't sign out", { description: message }));
  return (
    // Pending: busy but still focusable (aria-disabled, not disabled), so keyboard focus stays on the button.
    <Button
      type="button"
      variant="outline"
      size="sm"
      aria-busy={pending || undefined}
      aria-disabled={pending || undefined}
      className="aria-busy:cursor-wait aria-busy:hover:bg-background aria-busy:hover:text-foreground dark:aria-busy:hover:bg-input/30"
      onClick={signOut}
    >
      {pending ? <LoaderCircleIcon className="animate-spin" aria-hidden="true" /> : null}
      Sign out
    </Button>
  );
}
