import {
  ADDONS,
  AUTHS,
  BACKENDS,
  DATABASES,
  LAYOUTS,
  LINTERS,
  PACKAGE_MANAGERS,
  type ProjectConfig,
  projectConfigSchema,
  UI_LIBRARIES,
} from "@defied-forge/stack-config";

/** Every stack the CLI accepts (7200). */
export function allConfigs(): ProjectConfig[] {
  const addonSets = Array.from({ length: 2 ** ADDONS.length }, (_, mask) =>
    ADDONS.filter((_addon, bit) => (mask >> bit) & 1),
  );
  const configs: ProjectConfig[] = [];
  for (const layout of LAYOUTS)
    for (const backend of BACKENDS)
      for (const ui of UI_LIBRARIES)
        for (const database of DATABASES)
          for (const auth of AUTHS)
            for (const addons of addonSets)
              for (const lint of LINTERS)
                for (const packageManager of PACKAGE_MANAGERS) {
                  const config = { name: "shop", layout, backend, ui, database, auth, addons, lint, packageManager };
                  if (projectConfigSchema.safeParse(config).success) configs.push(config);
                }
  return configs;
}

type Tree = ReadonlyMap<string, string>;

/** The inline code spans of a generated Markdown file (they have no fenced blocks). */
export const codeSpans = (markdown: string) => [...markdown.matchAll(/`([^`\n]+)`/g)].map((match) => match[1] ?? "");

/**
 * Spans that name a file or folder of the project: relative paths with a slash (no spaces, URLs, routes or `@/`
 * imports), folders like `drizzle/`, and root files like `.env.example` or `compose.yaml`. `.env` isn't generated
 * (the CLI writes it).
 */
const PATH =
  /^(?:[\w.-][\w.@()[\]-]*(?:\/[\w.@()[\]-]+)+\/?|[\w.-]+\/|[\w.-]+\.(?:json|ya?ml|md|ts|mjs|example)|Dockerfile)$/;

export const pathSpans = (markdown: string) => codeSpans(markdown).filter((span) => PATH.test(span));

/** The paths `markdown` names that the project doesn't have, except the ones made later (by the CLI, a build...). */
export function missingPaths(tree: Tree, markdown: string, madeLater: readonly string[]): string[] {
  const paths = [...tree.keys()];
  return pathSpans(markdown).filter((path) => {
    const bare = path.replace(/\/$/, "");
    return !madeLater.includes(path) && !paths.some((file) => file === bare || file.startsWith(`${bare}/`));
  });
}

/** Every package.json script name of the tree, per file. */
export function workspaceScripts(tree: Tree): string[][] {
  return [...tree]
    .filter(([path]) => path.endsWith("package.json"))
    .map(([, content]) => Object.keys(JSON.parse(content).scripts ?? {}));
}
