import { describeSelection } from "@defied-forge/generator";
import { DEFAULTS, STEPS } from "@defied-forge/stack-config";
import { generateProject } from "@defied-forge/templates";
import {
  Blocks,
  FileCheck2,
  GitBranch,
  KeyRound,
  ScrollText,
  ServerCog,
  ShieldCheck,
  TestTube2,
  Workflow,
} from "lucide-react";
import Link from "next/link";
import { CommandBox } from "@/components/site/command-box";
import { HeroVisual } from "@/components/site/hero-visual";
import { Container, Section } from "@/components/site/layout";
import { Accent, Display, Lead } from "@/components/site/typography";
import {
  Badge,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui";

const PLUMBING = [
  {
    icon: KeyRound,
    title: "Authentication",
    text: "Sessions, OAuth, password reset: rebuilt in every project.",
  },
  {
    icon: Blocks,
    title: "Database",
    text: "Schema, migrations, connection handling, local setup.",
  },
  {
    icon: ServerCog,
    title: "API",
    text: "Routing, validation and error shapes the frontend can trust.",
  },
  {
    icon: TestTube2,
    title: "Testing",
    text: "A runner, the first tests, and the config nobody remembers.",
  },
  {
    icon: GitBranch,
    title: "CI/CD",
    text: "Lint, type check, test and build on every push.",
  },
  {
    icon: ScrollText,
    title: "Logging",
    text: "Structured output you can actually search later.",
  },
] as const;

const STATUS = [
  {
    icon: Workflow,
    title: "Pick your stack",
    text: "In the terminal wizard or the web builder. Incompatible options never show up.",
    state: "Available",
  },
  {
    icon: ShieldCheck,
    title: "Validate it",
    text: "One schema checks names, combinations and flags, then writes forge.json.",
    state: "Available",
  },
  {
    icon: FileCheck2,
    title: "Generate the project",
    text: "The default stack ships today: Postgres, Better Auth, Docker, CI and tests, with sign-up proven in CI. The rest of the menu is next.",
    state: "In progress",
  },
] as const;

/** What `forge create my-app --yes` really produces today; the hero shows it instead of invented copy. */
const HERO_RUN = generateProject({ name: "my-app", ...DEFAULTS, addons: [...DEFAULTS.addons] });

export default function Home() {
  return (
    <>
      <section className="relative overflow-hidden">
        <Container className="grid grid-cols-[minmax(0,1fr)] items-center gap-10 py-16 sm:py-24 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
          <div className="flex flex-col gap-6">
            <Badge status="success" variant="outline" className="self-start">
              Early access
            </Badge>
            <Display as="h1">
              Pick your stack once, <br /> <Accent italic>trust</Accent> it
              forever
            </Display>
            <Lead className="max-w-xl">
              Pick a production stack once, from the terminal or the browser.
              Defied Forge checks every combination with a single schema and
              generates the project. The default stack works today, sign-up
              included; the rest of the menu is next.
            </Lead>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <CommandBox
                command="npx @defied/forge-cli create my-app"
                label="Create command"
                className="sm:min-w-88"
              />
              <Link
                href="/new"
                className="inline-flex min-h-(--prism-control-md) items-center justify-center rounded-prism-md border border-prism-border-strong px-prism-4 text-prism-sm font-prism-medium text-prism-fg transition-colors hover:bg-prism-ghost-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-prism-ring"
              >
                Open the builder
              </Link>
            </div>
          </div>
          <HeroVisual
            // + forge.json, and the local .env when there are env vars: both added by the CLI's writer.
            fileCount={HERO_RUN.tree.size + 1 + (HERO_RUN.env.length > 0 ? 1 : 0)}
            pending={HERO_RUN.pending.map(describeSelection)}
          />
        </Container>
      </section>

      <Section
        id="problem"
        eyebrow="The problem"
        title={
          <>
            Six things every project needs, <Accent italic>none</Accent> of them
            your product
          </>
        }
        description="Teams lose their first weeks wiring the same infrastructure. It is never the part customers pay for."
      >
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {PLUMBING.map(({ icon: Icon, title, text }) => (
            <li key={title}>
              <Card variant="outlined" className="h-full pb-6">
                <CardHeader>
                  <Icon aria-hidden="true" className="size-5 text-prism-link" />
                  <CardTitle>{title}</CardTitle>
                  <CardDescription>{text}</CardDescription>
                </CardHeader>
              </Card>
            </li>
          ))}
        </ul>
      </Section>

      <Section
        id="how"
        eyebrow="How it works"
        title={
          <>
            Honest about <Accent>what works today</Accent>
          </>
        }
      >
        <ol className="grid gap-4 lg:grid-cols-3">
          {STATUS.map(({ icon: Icon, title, text, state }, index) => (
            <li key={title}>
              <Card variant="raised" className="h-full pb-6">
                <CardHeader>
                  <div className="flex items-center justify-between">
                    <span className="font-prism-mono text-prism-sm text-prism-muted-fg">
                      0{index + 1}
                    </span>
                    <Badge
                      status={state === "Available" ? "success" : "warning"}
                    >
                      {state}
                    </Badge>
                  </div>
                  <Icon aria-hidden="true" className="size-5 text-prism-link" />
                  <CardTitle>{title}</CardTitle>
                  <CardDescription>{text}</CardDescription>
                </CardHeader>
              </Card>
            </li>
          ))}
        </ol>
      </Section>

      <Section
        id="options"
        eyebrow="What you can pick"
        title={
          <>
            A short menu, <Accent italic>every</Accent> combination validated
          </>
        }
        description="Fewer options than the big generators, on purpose: each one is something we can keep working."
      >
        <dl className="grid gap-x-8 gap-y-6 sm:grid-cols-2 lg:grid-cols-3">
          {STEPS.map((step) => (
            <div
              key={step.field}
              className="flex flex-col gap-2 border-t border-prism-border pt-4"
            >
              <dt className="font-prism-medium text-prism-fg">{step.title}</dt>
              <dd className="text-prism-sm text-prism-muted-fg">
                {step.choices.map((choice) => choice.label).join(" · ")}
              </dd>
            </div>
          ))}
        </dl>
      </Section>

      <Section className="pb-24">
        <Card
          variant="outlined"
          className="flex flex-col items-start gap-6 p-8 sm:flex-row sm:items-center sm:justify-between"
        >
          <CardContent className="flex flex-col gap-2 p-0">
            <Display as="h3">
              Configure it in the <Accent italic>browser</Accent>
            </Display>
            <p className="text-prism-muted-fg">
              Same rules as the CLI, down to the last flag. Copy one command for
              it.
            </p>
          </CardContent>
          <Link
            href="/new"
            className="inline-flex min-h-(--prism-control-lg) items-center rounded-prism-lg bg-prism-primary px-prism-5 font-prism-medium text-prism-primary-fg transition-colors hover:bg-prism-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-prism-ring"
          >
            Open the builder
          </Link>
        </Card>
      </Section>
    </>
  );
}
