"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { authClient } from "@/lib/auth-client";

/** Ends the session and re-renders the page; sign-out-button.tsx only draws the button. */
export function useSignOut() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const signOut = async () => {
    setPending(true);
    await authClient.signOut();
    router.refresh();
    setPending(false);
  };
  return { pending, signOut };
}
