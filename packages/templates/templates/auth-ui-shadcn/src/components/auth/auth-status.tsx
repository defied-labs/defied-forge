import { headers } from "next/headers";
import Link from "next/link";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { getAuth } from "@/lib/auth";

/** Server Component: who is signed in, read from the session cookie on each request. */
export async function AuthStatus() {
  // headers() first: during `next build` it stops prerendering here, before Better Auth is created.
  const requestHeaders = await headers();
  const session = await getAuth().api.getSession({ headers: requestHeaders });
  if (!session) {
    return (
      <p className="text-muted-foreground text-sm">
        <Link href="/sign-in" className="text-primary underline underline-offset-4">
          Sign in
        </Link>{" "}
        or{" "}
        <Link href="/sign-up" className="text-primary underline underline-offset-4">
          create an account
        </Link>
      </p>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-3">
      <p className="min-w-0 break-all text-sm">
        Signed in as <strong>{session.user.email}</strong>
      </p>
      <SignOutButton />
    </div>
  );
}
