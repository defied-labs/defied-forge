"use client";

import { useSignOut } from "@/components/auth/use-sign-out";
import { Button, toast } from "@/components/ui";

export function SignOutButton() {
  const { pending, signOut } = useSignOut((message) =>
    toast({ status: "danger", title: "Couldn't sign out", description: message }),
  );
  return (
    <Button variant="outline" size="sm" loading={pending} onClick={signOut}>
      Sign out
    </Button>
  );
}
