import { GeneratorError, type Module, type PackageFragment, type VersionCatalog } from "./types";

type Merged = {
  dependencies: Map<string, string>;
  devDependencies: Map<string, string>;
  scripts: Map<string, { command: string; from: string }>;
  fields: Map<string, { value: unknown; from: string }>;
};

/**
 * Root package.json from every selected module's fragment. Versions come only from
 * the catalog; a script or field defined twice with different values is a conflict.
 */
export function buildPackageJson(name: string, modules: readonly Module[], catalog: VersionCatalog): string | undefined {
  const fragments = modules.flatMap((module) => (module.packageJson?.root ? [{ id: module.id, fragment: module.packageJson.root }] : []));
  if (fragments.length === 0) return undefined;

  const merged = fragments.reduce<Merged>((acc, { id, fragment }) => mergeFragment(acc, id, fragment, catalog), {
    dependencies: new Map(),
    devDependencies: new Map(),
    scripts: new Map(),
    fields: new Map(),
  });

  for (const dependency of merged.dependencies.keys()) {
    if (merged.devDependencies.has(dependency)) throw new GeneratorError(`"${dependency}" is both a dependency and a devDependency`);
  }

  // Only the generator-managed maps are omitted when empty; module fields are kept exactly as given.
  const managed = {
    scripts: sortedObject(new Map([...merged.scripts].map(([key, { command }]) => [key, command]))),
    dependencies: sortedObject(merged.dependencies),
    devDependencies: sortedObject(merged.devDependencies),
  };
  const manifest = {
    name,
    version: "0.1.0",
    private: true,
    ...Object.fromEntries([...merged.fields].sort(byKey).map(([key, { value }]) => [key, value])),
    ...Object.fromEntries(Object.entries(managed).filter(([, map]) => Object.keys(map).length > 0)),
  };
  return `${JSON.stringify(manifest, null, 2)}\n`;
}

function mergeFragment(acc: Merged, id: string, fragment: PackageFragment, catalog: VersionCatalog): Merged {
  const pin = (dependency: string) => {
    const version = catalog[dependency];
    if (version === undefined) throw new GeneratorError(`${id}: "${dependency}" is not in the versions catalog`);
    return version;
  };
  for (const dependency of fragment.dependencies ?? []) acc.dependencies.set(dependency, pin(dependency));
  for (const dependency of fragment.devDependencies ?? []) acc.devDependencies.set(dependency, pin(dependency));
  for (const [key, command] of Object.entries(fragment.scripts ?? {})) {
    const existing = acc.scripts.get(key);
    if (existing && existing.command !== command) throw new GeneratorError(`script "${key}" is defined by both ${existing.from} and ${id}`);
    acc.scripts.set(key, { command, from: id });
  }
  for (const [key, value] of Object.entries(fragment.fields ?? {})) {
    if (["name", "version", "private", "scripts", "dependencies", "devDependencies"].includes(key)) {
      throw new GeneratorError(`${id}: package.json field "${key}" is managed by the generator`);
    }
    // JSON objects put integer-like keys first, which would move them above "name".
    if (/^\d+$/.test(key)) throw new GeneratorError(`${id}: package.json field "${key}" is not a valid field name`);
    const existing = acc.fields.get(key);
    if (existing && canonical(existing.value) !== canonical(value)) {
      throw new GeneratorError(`package.json field "${key}" is set differently by ${existing.from} and ${id}`);
    }
    acc.fields.set(key, { value, from: id });
  }
  return acc;
}

const byKey = ([a]: [string, unknown], [b]: [string, unknown]) => (a < b ? -1 : a > b ? 1 : 0);

function sortedObject<T>(map: ReadonlyMap<string, T>): Record<string, T> {
  return Object.fromEntries([...map].sort(byKey));
}

/** JSON with object keys sorted at every level: the same value written in a different key order compares equal. */
function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, inner: unknown) =>
    inner !== null && typeof inner === "object" && !Array.isArray(inner)
      ? Object.fromEntries(Object.entries(inner as Record<string, unknown>).sort(byKey))
      : inner,
  );
}
