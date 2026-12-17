"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { authClient } from "@/lib/auth-client";

/**
 * Ends the session and re-renders the page; sign-out-button.tsx only draws the button and shows `onError`'s message
 * with your UI library's toast.
 */
export function useSignOut(onError: (message: string) => void) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  // The button stays focusable while pending (not disabled), so a second click must be ignored here.
  const running = useRef(false);
  const signOut = async () => {
    if (running.current) return;
    running.current = true;
    setPending(true);
    try {
      const { error } = await authClient.signOut();
      if (error) onError(error.message ?? "Couldn't sign out. Try again.");
      else router.refresh();
    } catch {
      onError("Couldn't reach the server. Check your connection and try again."); // The request never completed.
    } finally {
      running.current = false;
      setPending(false);
    }
  };
  return { pending, signOut };
}
