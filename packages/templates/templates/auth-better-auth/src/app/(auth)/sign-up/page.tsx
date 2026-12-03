import type { Metadata } from "next";
import { connection } from "next/server";
import { AuthForm } from "@/components/auth/auth-form";
import { enabledProviders } from "@/lib/oauth";

export const metadata: Metadata = { title: "Create an account" };

export default async function SignUpPage() {
  // Per request, not at build time: which OAuth providers are on depends on the runtime environment.
  await connection();
  return <AuthForm mode="sign-up" providers={enabledProviders()} />;
}
