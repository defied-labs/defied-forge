import type { Metadata } from "next";
import { Builder } from "@/components/builder/builder";
import { Container } from "@/components/site/layout";
import { Accent, Display, Lead } from "@/components/site/typography";

export const metadata: Metadata = {
  title: "Builder",
  description: "Configure your stack in the browser and copy one command for the Forge CLI.",
};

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
      <Builder />
    </Container>
  );
}
