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
      <p className="text-prism-sm text-prism-muted-fg">
        <Link href="/sign-in" className="text-prism-link underline">
          Sign in
        </Link>{" "}
        or{" "}
        <Link href="/sign-up" className="text-prism-link underline">
          create an account
        </Link>
      </p>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-prism-3">
      <p className="min-w-0 break-all text-prism-sm">
        Signed in as <strong>{session.user.email}</strong>
      </p>
      <SignOutButton />
    </div>
  );
}
