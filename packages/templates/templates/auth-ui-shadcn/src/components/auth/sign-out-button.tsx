"use client";

import { useSignOut } from "@/components/auth/use-sign-out";
import { Button } from "@/components/ui/button";

export function SignOutButton() {
  const { pending, signOut } = useSignOut();
  return (
    <Button variant="outline" size="sm" disabled={pending} aria-busy={pending} onClick={signOut}>
      Sign out
    </Button>
  );
}
