import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Toaster } from "@/components/ui";
import { SITE_NAME } from "@/lib/site";
import "./globals.css";

export const metadata: Metadata = {
  title: SITE_NAME,
  description: "Created with Defied Forge",
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en">
      <body className="min-h-dvh bg-prism-bg font-prism-sans text-prism-fg antialiased">
        {children}
        <Toaster />
      </body>
    </html>
  );
}
