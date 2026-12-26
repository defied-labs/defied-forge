import type { Metadata } from "next";
import { connection } from "next/server";
import { AuthForm } from "@/components/auth/auth-form";
import { verificationResult } from "@/lib/email/verification-result";
import { enabledProviders } from "@/lib/oauth";

export const metadata: Metadata = { title: "Sign in" };

type Props = Readonly<{ searchParams: Promise<Record<string, string | string[] | undefined>> }>;

export default async function SignInPage({ searchParams }: Props) {
  // Per request, not at build time: which OAuth providers are on depends on the runtime environment.
  await connection();
  return (
    <AuthForm
      mode="sign-in"
      providers={enabledProviders()}
      // A verification link lands here (VERIFIED_URL in use-auth-form.ts).
      verification={verificationResult(await searchParams)}
    />
  );
}
