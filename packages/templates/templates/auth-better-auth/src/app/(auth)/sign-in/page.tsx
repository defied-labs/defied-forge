import type { Metadata } from "next";
import { connection } from "next/server";
import { AuthForm } from "@/components/auth/auth-form";
import { enabledProviders } from "@/lib/oauth";

export const metadata: Metadata = { title: "Sign in" };

export default async function SignInPage() {
  // Per request, not at build time: which OAuth providers are on depends on the runtime environment.
  await connection();
  return <AuthForm mode="sign-in" providers={enabledProviders()} />;
}
