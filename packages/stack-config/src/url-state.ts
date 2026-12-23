import { FLAG_BY_FIELD, parseFlags, reconcileConfig, withDefaults } from "./resolve";
import { RUN_DEFAULTS, RUN_OPTIONS, type RunOption, type RunOptions } from "./run";
import {
  type ConfigField,
  compatibilityIssues,
  DEFAULTS,
  type ProjectConfig,
  projectConfigSchema,
  projectConfigShape,
  projectNameSchema,
} from "./schema";
import { type PartialConfig, STEPS } from "./steps";

/**
 * The web builder's state in its URL (/new?name=shop&layout=turborepo&...), so a stack can be shared as a link.
 * Keys are the CLI's flag names, values what the CLI takes, every option always written: a shared link keeps its
 * meaning when a default changes. Reading never throws: what a link gets wrong falls back to the default and is listed
 * in `ignored`, and the result always passes projectConfigSchema, so buildCreateCommand can't be handed anything else.
 */

/** The builder's project name when the link has none (or an invalid one). */
export const DEFAULT_PROJECT_NAME = "my-app";

export type UrlState = Readonly<{
  config: ProjectConfig;
  run: RunOptions;
  /** One sentence per value the link got wrong, starting with its key ("db: ..."). Unknown keys aren't listed. */
  ignored: readonly string[];
}>;

/** What configFromSearchParams reads: URLSearchParams, or Next's ReadonlyURLSearchParams. */
export type SearchParamsLike = Pick<URLSearchParams, "getAll">;

/** URL key per field: the CLI flag without its dashes (db, pm...). */
const keyOf = (field: ConfigField): string => FLAG_BY_FIELD[field].replace(/^--/, "");

const DEFAULT_CONFIG: ProjectConfig = Object.freeze({
  name: DEFAULT_PROJECT_NAME,
  ...DEFAULTS,
  addons: [...DEFAULTS.addons],
});

/** Every option, in wizard order, then the run options. Throws for a config the CLI would reject (like createArgs). */
export function searchParamsFromConfig(config: ProjectConfig, run: RunOptions = RUN_DEFAULTS): URLSearchParams {
  const valid = projectConfigSchema.parse(config);
  const options = STEPS.map((step): [string, string] => {
    const value = valid[step.field];
    return [keyOf(step.field), Array.isArray(value) ? value.join(",") || "none" : value];
  });
  const runOptions = RUN_OPTIONS.map((option): [string, string] => [option, String(run[option] === true)]);
  return new URLSearchParams([["name", valid.name], ...options, ...runOptions]);
}

/** A value from the link, safe to show in a notice: short, quoted, letters/digits/.,@/- only. */
function quote(raw: string): string {
  const shown = raw.slice(0, 40).replace(/[^\w.,@/ -]/g, "?");
  return `"${shown}${raw.length > 40 ? "..." : ""}"`;
}

type Read = Readonly<{ value?: string; problem?: string }>;

/** The key's one value. Missing is fine (default, silently); given twice or more is ambiguous (default, reported). */
function readOne(params: SearchParamsLike, key: string): Read {
  const values = params.getAll(key);
  if (values.length > 1) return { problem: `${key}: given twice or more, so it's ambiguous; using the default.` };
  return { value: values[0] };
}

/** A stack option exactly as the CLI's flag parser and the schema take it, or why not. */
function readOption(params: SearchParamsLike, field: ConfigField): Readonly<{ value?: unknown; problem?: string }> {
  const key = keyOf(field);
  const { value: raw, problem } = readOne(params, key);
  if (raw === undefined) return { problem };
  const parsed = parseFlags(undefined, { [key]: raw });
  const value = parsed.ok ? parsed.value[field] : undefined;
  if (value !== undefined && projectConfigShape[field].safeParse(value).success) return { value };
  return { problem: `${key}: ${quote(raw)} isn't an option; using the default.` };
}

function readName(params: SearchParamsLike): Readonly<{ value: string; problem?: string }> {
  const { value: raw, problem } = readOne(params, "name");
  if (raw === undefined) return { value: DEFAULT_PROJECT_NAME, problem };
  if (projectNameSchema.safeParse(raw).success) return { value: raw };
  return {
    value: DEFAULT_PROJECT_NAME,
    problem: `name: ${quote(raw)} isn't a valid project name; using "${DEFAULT_PROJECT_NAME}".`,
  };
}

function readRun(params: SearchParamsLike, option: RunOption): Readonly<{ value: boolean; problem?: string }> {
  const { value: raw, problem } = readOne(params, option);
  if (raw === "true" || raw === "false") return { value: raw === "true" };
  if (raw === undefined) return { value: RUN_DEFAULTS[option], problem };
  return { value: RUN_DEFAULTS[option], problem: `${option}: ${quote(raw)} isn't true or false; using the default.` };
}

/** Options the link gave that reconciling moved, with the rule that moved them. */
function moved(given: PartialConfig, before: ProjectConfig, after: ProjectConfig): string[] {
  const issues = compatibilityIssues(before);
  return STEPS.map((step) => step.field)
    .filter((field) => given[field] !== undefined && before[field] !== after[field])
    .map((field) => {
      const reason = issues.find((issue) => issue.field === field)?.message ?? "It doesn't fit the other options.";
      return `${keyOf(field)}: ${quote(String(before[field]))} can't be used here. ${reason} Using ${quote(String(after[field]))}.`;
    });
}

/** The builder's state from its URL. Never throws; see the module comment. */
export function configFromSearchParams(params: SearchParamsLike): UrlState {
  const name = readName(params);
  const options = STEPS.map((step) => [step.field, readOption(params, step.field)] as const);
  const runs = RUN_OPTIONS.map((option) => [option, readRun(params, option)] as const);

  const given: PartialConfig = Object.fromEntries(
    options.filter(([, read]) => read.value !== undefined).map(([field, read]) => [field, read.value]),
  );
  // Missing and refused options: the default when the link's other options allow it (wizard order), as the CLI does.
  const filled = { ...withDefaults(given), name: name.value } as ProjectConfig;
  const reconciled = reconcileConfig(filled);
  const run = Object.fromEntries(runs.map(([option, read]) => [option, read.value])) as RunOptions;
  const problems = [name.problem, ...options.map(([, read]) => read.problem), ...runs.map(([, read]) => read.problem)];
  const ignored = [...problems.filter((problem) => problem !== undefined), ...moved(given, filled, reconciled)];

  // Unreachable while withDefaults and reconcileConfig agree with the schema; if they ever don't, defaults, not a throw.
  if (!projectConfigSchema.safeParse(reconciled).success) {
    return {
      config: DEFAULT_CONFIG,
      run,
      ignored: [...ignored, "The link's options don't fit together; using the defaults."],
    };
  }
  return { config: reconciled, run, ignored };
}
