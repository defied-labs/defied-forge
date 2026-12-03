"use client";

import { useSignOut } from "@/components/auth/use-sign-out";
import { Button } from "@/components/ui";

export function SignOutButton() {
  const { pending, signOut } = useSignOut();
  return (
    <Button variant="outline" size="sm" loading={pending} onClick={signOut}>
      Sign out
    </Button>
  );
}
