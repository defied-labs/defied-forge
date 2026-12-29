import {
  ADDONS,
  type Addon,
  AUTHS,
  BACKENDS,
  type ConfigField,
  compatibilityIssues,
  DATABASES,
  LAYOUTS,
  LINTERS,
  PACKAGE_MANAGERS,
  type ProjectConfig,
  UI_LIBRARIES,
} from "./schema";

type Choice = Readonly<{ value: string; label: string; hint: string }>;

export type StepDefinition = Readonly<{
  field: ConfigField;
  title: string;
  description: string;
  multiple: boolean;
  choices: readonly Choice[];
}>;

type Labels<T extends string> = Readonly<Record<T, Readonly<{ label: string; hint: string }>>>;

const layoutLabels: Labels<(typeof LAYOUTS)[number]> = {
  single: { label: "Single app", hint: "One Next.js app, simplest to deploy" },
  turborepo: { label: "Turborepo", hint: "Monorepo: apps/web (+ apps/api)" },
};
const backendLabels: Labels<(typeof BACKENDS)[number]> = {
  next: { label: "Next.js route handlers", hint: "API lives inside the Next.js app" },
  hono: { label: "Hono", hint: "Lightweight, edge-ready API" },
  nestjs: { label: "NestJS", hint: "Structured API as its own app (Turborepo)" },
};
const databaseLabels: Labels<(typeof DATABASES)[number]> = {
  "postgres-drizzle": { label: "Postgres + Drizzle", hint: "Production default" },
  "sqlite-drizzle": { label: "SQLite + Drizzle", hint: "Zero-setup local file" },
  none: { label: "None", hint: "No database" },
};
const authLabels: Labels<(typeof AUTHS)[number]> = {
  "better-auth": { label: "Better Auth", hint: "Email + password, GitHub/Google optional; needs a database" },
  none: { label: "None", hint: "No authentication" },
};
const addonLabels: Labels<Addon> = {
  docker: { label: "Docker", hint: "Dockerfile + docker-compose" },
  "github-actions": { label: "GitHub Actions", hint: "CI: lint, type check, test, build" },
  vitest: { label: "Vitest", hint: "Test runner, plus tests for the auth and API code" },
  "agent-rules": { label: "Agent rules", hint: "AGENTS.md for AI coding agents (+ CLAUDE.md)" },
};
const uiLabels: Labels<(typeof UI_LIBRARIES)[number]> = {
  prism: { label: "Defied Prism", hint: "Recommended, Tailwind CSS" },
  shadcn: { label: "shadcn/ui", hint: "Radix + Tailwind CSS" },
};

const lintLabels: Labels<(typeof LINTERS)[number]> = {
  biome: { label: "Biome", hint: "Lint + format in one fast tool" },
  eslint: { label: "ESLint + Prettier", hint: "Next.js ESLint config, Prettier formatting" },
  none: { label: "None", hint: "No linter or formatter" },
};
const packageManagerLabels: Labels<(typeof PACKAGE_MANAGERS)[number]> = {
  pnpm: { label: "pnpm", hint: "Recommended" },
  npm: { label: "npm", hint: "Ships with Node.js" },
  bun: { label: "bun", hint: "Fast installs, needs Bun" },
};

function choices<T extends string>(values: readonly T[], labels: Labels<T>): Choice[] {
  return values.map((value) => ({ value, ...labels[value] }));
}

export const STEPS: readonly StepDefinition[] = [
  {
    field: "layout",
    title: "Layout",
    description: "How the repository is organised",
    multiple: false,
    choices: choices(LAYOUTS, layoutLabels),
  },
  {
    field: "backend",
    title: "Backend",
    description: "Where your API runs",
    multiple: false,
    choices: choices(BACKENDS, backendLabels),
  },
  {
    field: "ui",
    title: "UI library",
    description: "Components the app is built with",
    multiple: false,
    choices: choices(UI_LIBRARIES, uiLabels),
  },
  {
    field: "database",
    title: "Database",
    description: "Where your data lives",
    multiple: false,
    choices: choices(DATABASES, databaseLabels),
  },
  {
    field: "auth",
    title: "Authentication",
    description: "How users sign in",
    multiple: false,
    choices: choices(AUTHS, authLabels),
  },
  {
    field: "addons",
    title: "Addons",
    description: "Extras wired into the project",
    multiple: true,
    choices: choices(ADDONS, addonLabels),
  },
  {
    field: "lint",
    title: "Linter",
    description: "Lint and format checks",
    multiple: false,
    choices: choices(LINTERS, lintLabels),
  },
  {
    field: "packageManager",
    title: "Package manager",
    description: "Used to install and run the project",
    multiple: false,
    choices: choices(PACKAGE_MANAGERS, packageManagerLabels),
  },
];

export type PartialConfig = Readonly<Partial<ProjectConfig>>;

/**
 * Choices still valid given what is already decided, so the wizard never
 * offers a combination the schema would reject.
 */
export function availableChoices(step: StepDefinition, decided: PartialConfig): readonly Choice[] {
  if (step.multiple) return step.choices;
  return step.choices.filter((choice) => {
    const candidate = {
      layout: decided.layout ?? "turborepo",
      backend: decided.backend ?? "next",
      database: decided.database ?? "postgres-drizzle",
      auth: decided.auth ?? "none",
      [step.field]: choice.value,
    } as Pick<ProjectConfig, "layout" | "backend" | "database" | "auth">;
    return !compatibilityIssues(candidate).some((issue) => issue.involves.includes(step.field));
  });
}

export function labelFor(field: ConfigField, value: string): string {
  const step = STEPS.find((candidate) => candidate.field === field);
  return step?.choices.find((choice) => choice.value === value)?.label ?? value;
}

/** Human-readable recap, shared by the wizard and the non-interactive path. */
export function summarize(config: ProjectConfig): { label: string; value: string }[] {
  return [
    { label: "Name", value: config.name },
    ...STEPS.map((step) => {
      const raw = config[step.field];
      const value = Array.isArray(raw)
        ? raw.length > 0
          ? raw.map((item) => labelFor(step.field, item)).join(", ")
          : "None"
        : labelFor(step.field, raw);
      return { label: step.title, value };
    }),
  ];
}
