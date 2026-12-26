import { SIGN_IN_NOTICE, type SignInNotice } from "@/lib/sign-in-notice";

/** On the sign-in page: the email is verified, the password is changed, or why a link failed. */
export function AuthNotice({ notice }: Readonly<{ notice: SignInNotice }>) {
  const colors =
    notice === "verified" || notice === "password-changed"
      ? "border-prism-success-border bg-prism-success-bg text-prism-success-fg"
      : "border-prism-warning-border bg-prism-warning-bg text-prism-warning-fg";
  return (
    <p role="status" className={`rounded-prism-md border px-prism-3 py-prism-2 text-prism-sm ${colors}`}>
      {SIGN_IN_NOTICE[notice]}
    </p>
  );
}
