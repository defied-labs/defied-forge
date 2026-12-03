"use client";

import Link from "next/link";
import { type AuthFormProps, PROVIDER_LABELS, useAuthForm } from "@/components/auth/use-auth-form";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function AuthForm({ mode, providers }: AuthFormProps) {
  const { copy, error, pending, onSocial, onSubmit } = useAuthForm(mode);
  const invalid = error !== null;

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-4 py-12">
      <Card>
        <CardHeader>
          <CardTitle>
            <h1 className="text-2xl">{copy.title}</h1>
          </CardTitle>
          <CardDescription>{copy.description}</CardDescription>
        </CardHeader>
        {providers.length > 0 ? (
          <CardContent className="flex flex-col gap-2">
            {providers.map((provider) => (
              <Button
                key={provider}
                type="button"
                variant="outline"
                disabled={pending}
                onClick={() => onSocial(provider)}
              >
                Continue with {PROVIDER_LABELS[provider]}
              </Button>
            ))}
            <p className="text-center text-muted-foreground text-sm">or with your email</p>
          </CardContent>
        ) : null}
        <form onSubmit={onSubmit} className="flex flex-col gap-6">
          <CardContent className="flex flex-col gap-4">
            {mode === "sign-up" ? (
              <div className="flex flex-col gap-2">
                <Label htmlFor="name">Name</Label>
                <Input id="name" name="name" autoComplete="name" required />
              </div>
            ) : null}
            <div className="flex flex-col gap-2">
              <Label htmlFor="email">Email</Label>
              <Input id="email" name="email" type="email" autoComplete="email" required />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="password">Password</Label>
              <Input
                id="password"
                name="password"
                type="password"
                autoComplete={mode === "sign-up" ? "new-password" : "current-password"}
                minLength={8}
                required
                aria-invalid={invalid}
                aria-describedby={invalid ? "password-error" : undefined}
              />
              {invalid ? (
                <p id="password-error" role="alert" className="text-destructive text-sm">
                  {error}
                </p>
              ) : null}
            </div>
          </CardContent>
          <CardFooter className="flex flex-wrap items-center justify-between gap-4">
            <Button type="submit" disabled={pending} aria-busy={pending}>
              {copy.submit}
            </Button>
            <p className="text-muted-foreground text-sm">
              {copy.switchText}{" "}
              <Link href={copy.switchHref} className="text-primary underline underline-offset-4">
                {copy.switchLabel}
              </Link>
            </p>
          </CardFooter>
        </form>
      </Card>
    </main>
  );
}
