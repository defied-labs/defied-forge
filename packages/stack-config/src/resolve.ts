import { z } from "zod";
import {
  ADDONS,
  AUTHS,
  BACKENDS,
  type ConfigField,
  compatibilityIssues,
  DATABASES,
  DEFAULTS,
  LAYOUTS,
  LINTERS,
  PACKAGE_MANAGERS,
  type ProjectConfig,
  projectConfigSchema,
  projectNameSchema,
  UI_LIBRARIES,
} from "./schema";
import { availableChoices, type PartialConfig, STEPS, type StepDefinition } from "./steps";

/** Raw option values exactly as commander hands them over. */
export type RawFlags = Readonly<{
  layout?: string;
  backend?: string;
  ui?: string;
  db?: string;
  auth?: string;
  addons?: string;
  lint?: string;
  pm?: string;
}>;

/** Flag name users type, per config field. */
export const FLAG_BY_FIELD: Readonly<Record<ConfigField | "name", string>> = {
  name: "<project-name>",
  layout: "--layout",
  backend: "--backend",
  ui: "--ui",
  database: "--db",
  auth: "--auth",
  addons: "--addons",
  lint: "--lint",
  packageManager: "--pm",
};

export type Result<T> = Readonly<{ ok: true; value: T }> | Readonly<{ ok: false; errors: readonly string[] }>;

/** Commas or spaces: PowerShell hands `a,b` to pnpm's .ps1 shim as an array, which arrives here as "a b". */
const addonsFlag = z
  .string()
  .transform((raw) => (raw.trim() === "none" ? [] : raw.trim().split(/\s*,\s*|\s+/)))
  .pipe(z.array(z.enum(ADDONS)));

const fieldParsers = {
  layout: z.enum(LAYOUTS),
  backend: z.enum(BACKENDS),
  ui: z.enum(UI_LIBRARIES),
  database: z.enum(DATABASES),
  auth: z.enum(AUTHS),
  addons: addonsFlag,
  lint: z.enum(LINTERS),
  packageManager: z.enum(PACKAGE_MANAGERS),
} as const;

const rawKeyByField: Readonly<Record<ConfigField, keyof RawFlags>> = {
  layout: "layout",
  backend: "backend",
  ui: "ui",
  database: "db",
  auth: "auth",
  addons: "addons",
  lint: "lint",
  packageManager: "pm",
};

/** Validates each provided flag on its own; cross-field rules run once the config is complete. */
export function parseFlags(name: string | undefined, flags: RawFlags): Result<PartialConfig> {
  const errors: string[] = [];
  const entries: [string, unknown][] = [];

  if (name !== undefined) {
    const parsed = projectNameSchema.safeParse(name);
    if (parsed.success) entries.push(["name", parsed.data]);
    else errors.push(`${FLAG_BY_FIELD.name}: ${parsed.error.issues[0]?.message ?? "invalid"}`);
  }

  for (const field of Object.keys(fieldParsers) as ConfigField[]) {
    const raw = flags[rawKeyByField[field]];
    if (raw === undefined) continue;
    const parsed = fieldParsers[field].safeParse(raw);
    if (parsed.success) entries.push([field, parsed.data]);
    else errors.push(`${FLAG_BY_FIELD[field]}: invalid value "${raw}". ${describeAllowed(field)}`);
  }

  return errors.length > 0
    ? { ok: false, errors }
    : { ok: true, value: Object.freeze(Object.fromEntries(entries)) as PartialConfig };
}

function describeAllowed(field: ConfigField): string {
  const step = STEPS.find((candidate) => candidate.field === field);
  const values = step?.choices.map((choice) => choice.value).join(", ") ?? "";
  return field === "addons" ? `Use a comma-separated list of: ${values}, or "none".` : `Expected one of: ${values}.`;
}

/**
 * Rules broken by flags alone, reported before any wizard step so the user is
 * not walked through every question only to fail at the end.
 */
export function flagConflicts(config: PartialConfig): string[] {
  const candidate = {
    layout: config.layout ?? "turborepo",
    backend: config.backend ?? "next",
    database: config.database ?? "postgres-drizzle",
    auth: config.auth ?? "none",
  };
  return compatibilityIssues(candidate)
    .filter((issue) => issue.involves.every((field) => config[field] !== undefined))
    .map((issue) => `${FLAG_BY_FIELD[issue.field]}: ${issue.message}`);
}

export function missingFields(config: PartialConfig): (ConfigField | "name")[] {
  const fields: (ConfigField | "name")[] = ["name", ...STEPS.map((step) => step.field)];
  return fields.filter((field) => config[field] === undefined);
}

/** Fills every missing field with its default, falling back to the first compatible choice. */
export function withDefaults(config: PartialConfig): PartialConfig {
  // In wizard order: each step's choices depend on the answers before it. A new object per step (never mutated).
  let resolved = config;
  for (const step of STEPS) {
    if (resolved[step.field] !== undefined) continue;
    const value = step.multiple ? [...DEFAULTS.addons] : preferredChoice(step, resolved);
    resolved = { ...resolved, [step.field]: value };
  }
  return resolved;
}

/** The step's default when the earlier answers allow it, otherwise its first compatible choice. */
function preferredChoice(step: StepDefinition, earlier: PartialConfig): string | undefined {
  const allowed = availableChoices(step, earlier).map((choice) => choice.value);
  const preferred = DEFAULTS[step.field] as string;
  return allowed.includes(preferred) ? preferred : allowed[0];
}

/** Final gate: the full schema, including compatibility rules. */
export function finalizeConfig(config: PartialConfig): Result<ProjectConfig> {
  const parsed = projectConfigSchema.safeParse(config);
  if (parsed.success) return { ok: true, value: parsed.data };
  return {
    ok: false,
    errors: parsed.error.issues.map((issue) => {
      const field = issue.path[0] as ConfigField | "name" | undefined;
      return field ? `${FLAG_BY_FIELD[field] ?? field}: ${issue.message}` : issue.message;
    }),
  };
}

/**
 * After a user edits one field of a complete config, makes every *later* field
 * valid again (earlier choices win, in wizard order), preferring defaults.
 * Used by the web builder so a click can never leave the config invalid.
 */
export function reconcileConfig(config: ProjectConfig): ProjectConfig {
  let reconciled = config;
  for (const [index, step] of STEPS.entries()) {
    if (step.multiple) continue;
    const earlier = Object.fromEntries(
      STEPS.slice(0, index).map((s) => [s.field, reconciled[s.field]]),
    ) as PartialConfig;
    const allowed = availableChoices(step, earlier).map((choice) => choice.value);
    if (allowed.includes(reconciled[step.field] as string)) continue;
    reconciled = { ...reconciled, [step.field]: preferredChoice(step, earlier) };
  }
  return reconciled;
}
