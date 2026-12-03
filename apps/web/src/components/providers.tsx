"use client";

import { RootProvider } from "fumadocs-ui/provider/next";
import { Toaster } from "@/components/ui";

/**
 * Fumadocs' RootProvider owns theming (next-themes, class strategy, so Prism's
 * `.dark` tokens and our ThemeToggle keep working) and the docs search dialog.
 */
export default function Providers({ children }: { children: React.ReactNode }) {
  return (
    <RootProvider // hotKey: false: Fumadocs binds a bare "d" to the theme toggle by default (fails WCAG 2.1.4).
      theme={{
        attribute: "class",
        defaultTheme: "system",
        enableSystem: true,
        disableTransitionOnChange: true,
        hotKey: false,
      }}
    >
      {children}
      <Toaster />
    </RootProvider>
  );
}
