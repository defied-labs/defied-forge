import { Check } from "lucide-react";
import type { Metadata, Route } from "next";
import Link from "next/link";
import { Container } from "@/components/site/layout";
import { Accent, Display, Lead } from "@/components/site/typography";
import {
  Badge,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui";

export const metadata: Metadata = {
  title: "Pricing",
  description:
    "Free for individuals. A Team plan is planned; nothing is billed today.",
};

type Plan = Readonly<{
  name: string;
  price: string;
  cadence: string;
  status: "Available" | "Planned";
  description: string;
  features: readonly string[];
  cta: Readonly<{ label: string; href: Route }> | null;
}>;

const PLANS: readonly Plan[] = [
  {
    name: "Free",
    price: "€0",
    cadence: "forever",
    status: "Available",
    description: "Everything that works today, for anyone.",
    features: [
      "Forge CLI with the interactive wizard",
      "Web builder with the same rules",
      "Every stack option and combination",
      "Validated forge.json config",
    ],
    cta: { label: "Open the builder", href: "/new" },
  },
  {
    name: "Team",
    price: "TBD",
    cadence: "per seat",
    status: "Planned",
    description:
      "For teams that want one blessed stack everywhere. Not available yet.",
    features: [
      "Shared stack presets for your organization",
      "Template marketplace and private plugins",
      "AI architecture assistant",
      "Priority support",
    ],
    cta: null,
  },
];

export default function PricingPage() {
  return (
    <Container className="py-12 sm:py-16">
      <header className="mb-12 flex max-w-2xl flex-col gap-3">
        <Display as="h1">
          Free while you <Accent italic>build</Accent>
        </Display>
        <Lead>
          Freemium with a Team plan later. Nothing is billed today, and nothing
          below is a promise with a date.
        </Lead>
      </header>

      <ul className="grid gap-6 md:grid-cols-2">
        {PLANS.map((plan) => (
          <li key={plan.name}>
            <Card
              variant={plan.status === "Available" ? "outlined" : "flat"}
              className={`flex h-full flex-col ${plan.status === "Planned" ? "border border-dashed border-prism-border-strong" : ""}`}
            >
              <CardHeader>
                <div className="flex items-center justify-between">
                  <CardTitle level={2}>{plan.name}</CardTitle>
                  <Badge
                    status={plan.status === "Available" ? "success" : "neutral"}
                  >
                    {plan.status}
                  </Badge>
                </div>
                <p className="flex items-baseline gap-2">
                  <span className="font-display text-4xl text-prism-fg">
                    {plan.price}
                  </span>
                  <span className="text-prism-sm text-prism-muted-fg">
                    {plan.cadence}
                  </span>
                </p>
                <CardDescription>{plan.description}</CardDescription>
              </CardHeader>
              <CardContent className="flex-1">
                <ul className="flex flex-col gap-2">
                  {plan.features.map((feature) => (
                    <li
                      key={feature}
                      className="flex gap-2 text-prism-sm text-prism-fg"
                    >
                      <Check
                        aria-hidden="true"
                        className="mt-0.5 size-4 shrink-0 text-prism-link"
                      />
                      {feature}
                    </li>
                  ))}
                </ul>
              </CardContent>
              <CardFooter>
                {plan.cta ? (
                  <Link
                    href={plan.cta.href}
                    className="inline-flex min-h-(--prism-control-md) w-full items-center justify-center rounded-prism-md bg-prism-primary px-prism-4 text-prism-sm font-prism-medium text-prism-primary-fg transition-colors hover:bg-prism-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-prism-ring"
                  >
                    {plan.cta.label}
                  </Link>
                ) : (
                  <p className="w-full text-center text-prism-sm text-prism-muted-fg">
                    Not available yet
                  </p>
                )}
              </CardFooter>
            </Card>
          </li>
        ))}
      </ul>
    </Container>
  );
}
