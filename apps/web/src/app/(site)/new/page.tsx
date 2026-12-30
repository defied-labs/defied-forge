import type { Metadata } from "next";
import { Suspense } from "react";
import { Builder } from "@/components/builder/builder";
import { Container } from "@/components/site/layout";
import { Accent, Display, Lead } from "@/components/site/typography";

export const metadata: Metadata = {
  title: "Builder",
  description: "Configure your stack in the browser and copy one command for the Forge CLI.",
};

/** What the static page holds while the options, which depend on the URL, load: their place, so nothing jumps. */
function BuilderPlaceholder() {
  return (
    <div className="flex min-h-svh flex-col gap-8">
      <p className="text-prism-sm text-prism-muted-fg">Loading the options…</p>
      <div aria-hidden="true" className="grid gap-2 sm:grid-cols-2 lg:max-w-2xl">
        {["a", "b", "c", "d", "e", "f"].map((key) => (
          <div key={key} className="h-16 rounded-prism-lg border border-prism-border bg-prism-bg-subtle" />
        ))}
      </div>
    </div>
  );
}

export default function BuilderPage() {
  return (
    <Container className="py-12 sm:py-16">
      <header className="mb-10 flex max-w-2xl flex-col gap-3">
        <Display as="h1">
          Build your <Accent italic>stack</Accent>
        </Display>
        <Lead>
          Options that don&apos;t fit your earlier choices disappear, so every command you copy is one the CLI accepts.
        </Lead>
      </header>
      <Suspense fallback={<BuilderPlaceholder />}>
        <Builder />
      </Suspense>
    </Container>
  );
}
