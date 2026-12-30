import type { ConfigField, ProjectConfig } from "@defied-forge/stack-config";
import { buildPackageJson, type OwnedFragment } from "./package-json";
import { assertNoCaseCollisions, assertSafePath } from "./paths";
import { containsMarker, fillSlots, findSlots, interpolate, toLf } from "./text";
import {
  type EnvVar,
  type GenerateResult,
  GeneratorError,
  type Module,
  type Selection,
  type VersionCatalog,
  WORKSPACES,
  type Workspace,
} from "./types";

/** Files the generator writes itself from module data (in any folder); a module shipping them is a bug. */
const GENERATED_NAMES = new Set(["package.json", ".env.example"]);

/** Folder of each workspace, as a path prefix ("" or "apps/web/"). Single layout: everything at the root. */
function workspaceDirs(config: ProjectConfig): Readonly<Record<Workspace, string>> {
  return config.layout === "turborepo"
    ? { root: "", web: "apps/web/", api: "apps/api/", db: "packages/db/" }
    : { root: "", web: "", api: "", db: "" };
}

/** Root: the project's name. apps/web/ -> "web". packages/db/ -> "@repo/db" (the scope keeps it off npm's namespace). */
function workspacePackageName(dir: string, projectName: string): string {
  if (dir === "") return projectName;
  const folder = dir.split("/").at(-2) ?? dir;
  return dir.startsWith("packages/") ? `@repo/${folder}` : folder;
}

type GenerateInput = Readonly<{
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
  const dirs = workspaceDirs(config);
  const raw = collectFiles(selected, values, dirs, config);
  const fills = collectFills(selected, raw, values, config);
  const env = selected.flatMap((module) =>
    typeof module.env === "function" ? module.env(config) : (module.env ?? []),
  );

  const entries: [string, string][] = [...raw].map(([path, content]) => {
    return [path, fillSlots(path, content, fills)];
  });
  for (const [dir, fragments] of packageFragments(selected, config, dirs)) {
    entries.push([`${dir}package.json`, buildPackageJson(workspacePackageName(dir, config.name), fragments, versions)]);
  }
  const envExample = buildEnvExample(env);
  if (envExample !== undefined) entries.push([`${dirs.root}.env.example`, envExample]);

  for (const [path] of entries) assertSafePath(path);
  assertNoCaseCollisions(entries.map(([path]) => path));

  const implemented = new Set(selected.flatMap((module) => module.implements(config)));
  return {
    tree: new Map(entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))),
    modules: selected.map((module) => module.id),
    pending: requiredSelections(config).filter((selection) => !implemented.has(selection)),
    env,
    envDir: dirs.root,
    nextSteps: selected.flatMap((module) => module.nextSteps?.(config) ?? []),
  };
}

/** package.json fragments grouped by target folder, in module order (single layout: one folder, one file). */
function packageFragments(
  modules: readonly Module[],
  config: ProjectConfig,
  dirs: Readonly<Record<Workspace, string>>,
): Map<string, OwnedFragment[]> {
  const targets = new Map<string, OwnedFragment[]>();
  for (const module of modules) {
    const perWorkspace =
      typeof module.packageJson === "function" ? module.packageJson(config) : (module.packageJson ?? {});
    for (const workspace of WORKSPACES) {
      const fragment = perWorkspace[workspace];
      if (fragment)
        targets.set(dirs[workspace], [...(targets.get(dirs[workspace]) ?? []), { id: module.id, fragment }]);
    }
  }
  return targets;
}

/**
 * Every single-value config field. `satisfies` makes a new ProjectConfig field a type
 * error here until it's listed, so no config value can be silently dropped from `pending`.
 */
const SINGLE_VALUE_FIELDS = {
  layout: true,
  backend: true,
  ui: true,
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

function collectFiles(
  modules: readonly Module[],
  values: Readonly<Record<string, string>>,
  dirs: Readonly<Record<Workspace, string>>,
  config: ProjectConfig,
): Map<string, string> {
  const owners = new Map<string, string>();
  const files = new Map<string, string>();
  for (const module of modules) {
    const perWorkspace = typeof module.files === "function" ? module.files(config) : (module.files ?? {});
    for (const workspace of WORKSPACES) {
      for (const [relative, content] of Object.entries(perWorkspace[workspace] ?? {})) {
        const path = `${dirs[workspace]}${relative}`;
        if (GENERATED_NAMES.has(relative.slice(relative.lastIndexOf("/") + 1))) {
          throw new GeneratorError(`${module.id}: ${path} is generated from module data, not a template file`);
        }
        const owner = owners.get(path);
        if (owner !== undefined) throw new GeneratorError(`${path} is written by both ${owner} and ${module.id}`);
        owners.set(path, module.id);
        const template = toLf(content);
        // What still reads like a marker without the real ones is misspelt, or in the wrong comment syntax for the file.
        // Before the values go in: the project's name may read like one too.
        if (containsMarker(fillSlots(path, template, new Map())))
          throw new GeneratorError(`${path}: malformed forge:slot marker (wrong comment syntax for this file type?)`);
        files.set(path, interpolate(path, template, values));
      }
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
      if (!declared.has(slot))
        throw new GeneratorError(`${module.id} fills slot "${slot}", which no selected file declares`);
      if (containsMarker(content))
        throw new GeneratorError(`${module.id}: the fill for slot "${slot}" contains a forge:slot marker`);
      fills.set(slot, [...(fills.get(slot) ?? []), interpolate(`${module.id} slot ${slot}`, content, values)]);
    }
  }
  return fills;
}

function buildEnvExample(vars: readonly EnvVar[]): string | undefined {
  const seen = new Set<string>();
  for (const variable of vars) {
    if (seen.has(variable.key)) throw new GeneratorError(`env var ${variable.key} is declared twice`);
    seen.add(variable.key);
  }
  const blocks = vars
    .filter((variable) => !variable.localOnly)
    .map((variable) => `# ${variable.description}\n${variable.key}=${variable.example}`);
  return blocks.length === 0 ? undefined : `${blocks.join("\n\n")}\n`;
}
