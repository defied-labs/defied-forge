import { z } from "zod";

/**
 * Single source of truth for `forge create`: flags, wizard steps, defaults and
 * compatibility rules are all derived from this file.
 */

export const LAYOUTS = ["single", "turborepo"] as const;
export const BACKENDS = ["next", "hono", "nestjs"] as const;
export const DATABASES = ["postgres-drizzle", "sqlite-drizzle", "none"] as const;
export const AUTHS = ["better-auth", "none"] as const;
export const ADDONS = ["docker", "github-actions", "vitest", "agent-rules"] as const;
export const UI_LIBRARIES = ["prism", "shadcn"] as const;
export const LINTERS = ["biome", "eslint", "none"] as const;
export const PACKAGE_MANAGERS = ["pnpm", "npm", "bun"] as const;

export type Layout = (typeof LAYOUTS)[number];
export type Backend = (typeof BACKENDS)[number];
export type Database = (typeof DATABASES)[number];
export type Auth = (typeof AUTHS)[number];
export type Addon = (typeof ADDONS)[number];
export type UiLibrary = (typeof UI_LIBRARIES)[number];
export type Linter = (typeof LINTERS)[number];
export type PackageManager = (typeof PACKAGE_MANAGERS)[number];

const RESERVED_NAMES = new Set(["node_modules", "favicon.ico"]);
/** Windows device names are reserved with or without an extension (CON, nul.txt, com1.js...). */
const WINDOWS_DEVICE_NAME = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/;

/**
 * npm package name rules (unscoped), plus what makes a folder name unsafe on
 * Windows. Together they keep the target directory a single safe path segment.
 */
export const projectNameSchema = z
  .string()
  .min(1, "Project name is required.")
  .max(214, "Project name must be at most 214 characters.")
  .regex(/^[a-z0-9][a-z0-9._-]*$/, "Use lowercase letters, digits, '.', '_' or '-', starting with a letter or digit.")
  .refine((name) => !name.endsWith("."), "Project name must not end with '.'.")
  .refine((name) => !RESERVED_NAMES.has(name), "That name is reserved.")
  .refine((name) => !WINDOWS_DEVICE_NAME.test(name), "That name is a reserved device name on Windows.");

/** The stack's fields, shared by the CLI's config and forge.json (which adds `version` and `generator`). */
export const projectConfigShape = {
  name: projectNameSchema,
  layout: z.enum(LAYOUTS),
  backend: z.enum(BACKENDS),
  ui: z.enum(UI_LIBRARIES),
  database: z.enum(DATABASES),
  auth: z.enum(AUTHS),
  addons: z.array(z.enum(ADDONS)).refine((list) => new Set(list).size === list.length, "Addons must not repeat."),
  lint: z.enum(LINTERS),
  packageManager: z.enum(PACKAGE_MANAGERS),
};

/** Cross-field rules as a zod refinement, reported on the field the rule names. */
export function refineCompatibility(config: RuleInput, ctx: z.core.$RefinementCtx): void {
  for (const issue of compatibilityIssues(config)) {
    ctx.addIssue({ code: "custom", path: [issue.field], message: issue.message });
  }
}

export const projectConfigSchema = z.object(projectConfigShape).strict().superRefine(refineCompatibility);

export type ProjectConfig = z.infer<typeof projectConfigSchema>;
export type ConfigField = Exclude<keyof ProjectConfig, "name">;

/** `field` is where the error is reported; `involves` lists every field that can resolve it. */
export type CompatibilityIssue = Readonly<{ field: ConfigField; involves: readonly ConfigField[]; message: string }>;

type RuleInput = Pick<ProjectConfig, "layout" | "backend" | "database" | "auth">;

export type CompatibilityRule = CompatibilityIssue &
  Readonly<{
    /** Short form for docs, e.g. "--backend nestjs requires --layout turborepo". */
    summary: string;
    violatedBy: (config: RuleInput) => boolean;
  }>;

/** Cross-field rules, as data: the CLI, the wizard, the web builder and the docs all read this list. */
export const COMPATIBILITY_RULES: readonly CompatibilityRule[] = [
  {
    field: "backend",
    involves: ["backend", "layout"],
    summary: "--backend nestjs requires --layout turborepo",
    message: "NestJS runs as a separate app and needs --layout turborepo.",
    violatedBy: (config) => config.backend === "nestjs" && config.layout !== "turborepo",
  },
  {
    field: "auth",
    involves: ["auth", "database"],
    summary: "--auth better-auth requires a --db other than none",
    message: "Better Auth stores users and sessions, so it needs a database.",
    violatedBy: (config) => config.auth === "better-auth" && config.database === "none",
  },
];

/** Rules a (possibly partial-with-defaults) config breaks. Kept separate so UIs can hide options instead of failing late. */
export function compatibilityIssues(config: RuleInput): CompatibilityIssue[] {
  return COMPATIBILITY_RULES.filter((rule) => rule.violatedBy(config)).map(({ field, involves, message }) => ({
    field,
    involves,
    message,
  }));
}

export const DEFAULTS: Readonly<Omit<ProjectConfig, "name">> = Object.freeze({
  layout: "single",
  backend: "next",
  ui: "prism",
  database: "postgres-drizzle",
  auth: "better-auth",
  addons: Object.freeze([...ADDONS]) as Addon[],
  lint: "biome",
  packageManager: "pnpm",
});
