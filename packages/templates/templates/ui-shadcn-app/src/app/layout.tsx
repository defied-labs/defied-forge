import type { Metadata } from "next";
import { ThemeProvider } from "next-themes";
import type { ReactNode } from "react";
import { Toaster } from "@/components/ui/sonner";
import { SITE_NAME } from "@/lib/site";
import "./globals.css";

export const metadata: Metadata = {
  title: SITE_NAME,
  description: "Created with Defied Forge",
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    // next-themes sets the "dark" class on <html> before React hydrates: the warning it would cause is expected.
    <html lang="en" suppressHydrationWarning>
      <body className="min-h-dvh bg-background text-foreground antialiased">
        {/* Follows the system theme (light/dark in globals.css); call useTheme().setTheme to add a toggle. */}
        <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
          {children}
          {/* sonner's light rich colors are under WCAG AA (4.36:1 error, 4.29:1 success, 4.35:1 info, 3.07:1 warning):
              darker text in light mode, its own values restated for dark (the class overrides the theme's variable
              either way). */}
          <Toaster
            richColors
            toastOptions={{
              classNames: {
                error: "[--error-text:hsl(360,100%,40%)] dark:[--error-text:hsl(358,100%,81%)]",
                success: "[--success-text:hsl(140,100%,22%)] dark:[--success-text:hsl(150,86%,65%)]",
                info: "[--info-text:hsl(210,92%,44%)] dark:[--info-text:hsl(216,87%,65%)]",
                warning: "[--warning-text:hsl(31,92%,36%)] dark:[--warning-text:hsl(46,87%,65%)]",
              },
            }}
          />
        </ThemeProvider>
      </body>
    </html>
  );
}
