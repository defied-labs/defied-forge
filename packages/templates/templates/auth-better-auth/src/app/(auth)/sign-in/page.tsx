import type { Metadata } from "next";
import { connection } from "next/server";
import { AuthForm } from "@/components/auth/auth-form";
import { workingLinkToken } from "@/lib/auth";
import { enabledProviders } from "@/lib/oauth";
import { signInNotice } from "@/lib/sign-in-notice";

export const metadata: Metadata = { title: "Sign in" };

type Props = Readonly<{ searchParams: Promise<Record<string, string | string[] | undefined>> }>;

export default async function SignInPage({ searchParams }: Props) {
  // Per request, not at build time: which OAuth providers are on depends on the runtime environment.
  await connection();
  const query = await searchParams;
  const verificationToken = await workingLinkToken(query.verify);
  return (
    <AuthForm
      mode="sign-in"
      providers={enabledProviders()}
      // Verification links and a changed password land here.
      notice={signInNotice(query, verificationToken !== undefined)}
      verificationToken={verificationToken}
    />
  );
}
