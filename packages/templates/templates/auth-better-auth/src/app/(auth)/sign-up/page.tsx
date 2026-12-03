import type { Metadata } from "next";
import { connection } from "next/server";
import { AuthForm } from "@/components/auth/auth-form";
import { enabledProviders } from "@/lib/oauth";

export const metadata: Metadata = { title: "Create an account" };

export default async function SignUpPage() {
  // Per request, not at build time: which OAuth providers are on depends on the runtime environment.
  await connection();
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-prism-4 py-prism-12">
      <AuthForm mode="sign-up" providers={enabledProviders()} />
    </main>
  );
}
