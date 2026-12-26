import type { Metadata } from "next";
import { connection } from "next/server";
import { AuthForm } from "@/components/auth/auth-form";
import { enabledProviders } from "@/lib/oauth";
import { signInNotice } from "@/lib/sign-in-notice";

export const metadata: Metadata = { title: "Sign in" };

type Props = Readonly<{ searchParams: Promise<Record<string, string | string[] | undefined>> }>;

export default async function SignInPage({ searchParams }: Props) {
  // Per request, not at build time: which OAuth providers are on depends on the runtime environment.
  await connection();
  return (
    <AuthForm
      mode="sign-in"
      providers={enabledProviders()}
      // Verification links and a changed password land here.
      notice={signInNotice(await searchParams)}
    />
  );
}
