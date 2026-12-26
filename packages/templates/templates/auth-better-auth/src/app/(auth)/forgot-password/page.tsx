import type { Metadata } from "next";
import { connection } from "next/server";
import { ForgotPasswordForm } from "@/components/auth/forgot-password-form";

export const metadata: Metadata = { title: "Forgot your password?" };

export default async function ForgotPasswordPage() {
  // Per request: a form submitted before its JavaScript loads is a POST to this page, which a static page refuses.
  await connection();
  return <ForgotPasswordForm />;
}
