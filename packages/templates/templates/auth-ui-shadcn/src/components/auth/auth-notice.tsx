import { SIGN_IN_NOTICE, type SignInNotice } from "@/lib/sign-in-notice";

/** On the sign-in page: the email is verified, the password is changed, or why a link failed. */
export function AuthNotice({ notice }: Readonly<{ notice: SignInNotice }>) {
  const colors =
    notice === "verified" || notice === "password-changed"
      ? "bg-muted text-foreground"
      : "border-destructive/50 text-destructive";
  return (
    <p role="status" className={`rounded-md border px-3 py-2 text-sm ${colors}`}>
      {SIGN_IN_NOTICE[notice]}
    </p>
  );
}
