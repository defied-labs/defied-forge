import type { ConfigField, ProjectConfig } from "@defied-forge/stack-config";
import { buildPackageJson } from "./package-json";
import { assertNoCaseCollisions, assertSafePath } from "./paths";
import { containsMarker, fillSlots, findSlots, interpolate, toLf } from "./text";
import { type EnvVar, type GenerateResult, GeneratorError, type Module, type Selection, type VersionCatalog } from "./types";

/** Files the generator writes itself from module data; a module shipping them is a bug. */
const GENERATED_PATHS = new Set(["package.json", ".env.example"]);

export type GenerateInput = Readonly<{
  config: ProjectConfig;
  modules: readonly Module[];
  versions: VersionCatalog;
  /** Extra `__name__` values (e.g. tool versions for config $schema URLs). `projectName` always comes from the config. */
  placeholders?: Readonly<Record<string, string>>;
}>;

/**
 * Pure and deterministic: same config, modules and catalog -> same bytes.
 * Throws GeneratorError for module bugs (conflicts, unknown slots or placeholders, unsafe paths).
 */
export function generate({ config, modules, versions, placeholders = {} }: GenerateInput): GenerateResult {
  const selected = modules.filter((module) => module.when(config));
  assertUniqueIds(selected);

  const values = { ...placeholders, projectName: config.name };
  const raw = collectFiles(selected, values);
  const fills = collectFills(selected, raw, values, config);
  const env = selected.flatMap((module) => module.env ?? []);

  const entries: [string, string][] = [...raw].map(([path, content]) => {
    const filled = fillSlots(path, content, fills);
    // Anything still mentioning forge:slot is a malformed marker or one in the wrong comment syntax for the file.
    if (containsMarker(filled)) throw new GeneratorError(`${path}: malformed forge:slot marker (wrong comment syntax for this file type?)`);
    return [path, filled];
  });
  const packageJson = buildPackageJson(config.name, selected, versions);
  if (packageJson !== undefined) entries.push(["package.json", packageJson]);
  const envExample = buildEnvExample(env);
  if (envExample !== undefined) entries.push([".env.example", envExample]);

  for (const [path] of entries) assertSafePath(path);
  assertNoCaseCollisions(entries.map(([path]) => path));

  const implemented = new Set(selected.flatMap((module) => module.implements(config)));
  return {
    tree: new Map(entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))),
    modules: selected.map((module) => module.id),
    pending: requiredSelections(config).filter((selection) => !implemented.has(selection)),
    env,
    nextSteps: selected.flatMap((module) => module.nextSteps?.(config) ?? []),
  };
}

/**
 * Every single-value config field. `satisfies` makes a new ProjectConfig field a type
 * error here until it's listed, so no config value can be silently dropped from `pending`.
 */
const SINGLE_VALUE_FIELDS = {
  layout: true,
  backend: true,
  database: true,
  auth: true,
  lint: true,
  packageManager: true,
} as const satisfies Record<Exclude<ConfigField, "addons">, true>;

/** Every selection a config asks for. `none` values ask for nothing. */
export function requiredSelections(config: ProjectConfig): Selection[] {
  const single = (Object.keys(SINGLE_VALUE_FIELDS) as (keyof typeof SINGLE_VALUE_FIELDS)[])
    .filter((field) => config[field] !== "none")
    .map((field): Selection => `${field}:${config[field]}`);
  return [...single, ...config.addons.map((addon): Selection => `addon:${addon}`)];
}

function assertUniqueIds(modules: readonly Module[]): void {
  const ids = new Set<string>();
  for (const { id } of modules) {
    if (ids.has(id)) throw new GeneratorError(`module "${id}" is registered twice`);
    ids.add(id);
  }
}

function collectFiles(modules: readonly Module[], values: Readonly<Record<string, string>>): Map<string, string> {
  const owners = new Map<string, string>();
  const files = new Map<string, string>();
  for (const module of modules) {
    for (const [path, content] of Object.entries(module.files ?? {})) {
      if (GENERATED_PATHS.has(path)) throw new GeneratorError(`${module.id}: ${path} is generated from module data, not a template file`);
      const owner = owners.get(path);
      if (owner !== undefined) throw new GeneratorError(`${path} is written by both ${owner} and ${module.id}`);
      owners.set(path, module.id);
      files.set(path, interpolate(path, toLf(content), values));
    }
  }
  return files;
}

function collectFills(
  modules: readonly Module[],
  files: ReadonlyMap<string, string>,
  values: Readonly<Record<string, string>>,
  config: ProjectConfig,
): Map<string, string[]> {
  const declared = new Map<string, string>();
  for (const [path, content] of files) {
    for (const slot of findSlots(path, content)) {
      const other = declared.get(slot);
      if (other !== undefined) throw new GeneratorError(`slot "${slot}" is declared in both ${other} and ${path}`);
      declared.set(slot, path);
    }
  }
  const fills = new Map<string, string[]>();
  for (const module of modules) {
    const slots = typeof module.slots === "function" ? module.slots(config) : (module.slots ?? {});
    for (const [slot, content] of Object.entries(slots)) {
      if (!declared.has(slot)) throw new GeneratorError(`${module.id} fills slot "${slot}", which no selected file declares`);
      if (containsMarker(content)) throw new GeneratorError(`${module.id}: the fill for slot "${slot}" contains a forge:slot marker`);
      fills.set(slot, [...(fills.get(slot) ?? []), interpolate(`${module.id} slot ${slot}`, content, values)]);
    }
  }
  return fills;
}

function buildEnvExample(vars: readonly EnvVar[]): string | undefined {
  if (vars.length === 0) return undefined;
  const seen = new Set<string>();
  const blocks = vars.map((variable) => {
    if (seen.has(variable.key)) throw new GeneratorError(`env var ${variable.key} is declared twice`);
    seen.add(variable.key);
    return `# ${variable.description}\n${variable.key}=${variable.example}`;
  });
  return `${blocks.join("\n\n")}\n`;
}
