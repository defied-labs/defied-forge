"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui";
import { authClient } from "@/lib/auth-client";

export function SignOutButton() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const signOut = async () => {
    setPending(true);
    await authClient.signOut();
    router.refresh();
    setPending(false);
  };
  return (
    <Button variant="outline" size="sm" loading={pending} onClick={signOut}>
      Sign out
    </Button>
  );
}
