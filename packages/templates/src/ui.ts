import type { Files } from "@defied-forge/generator";
import type { ProjectConfig, UiLibrary } from "@defied-forge/stack-config";
import { TEMPLATE_FILES } from "./generated/files";

/**
 * Per UI library: the files that draw the app. Logic stays in the shared modules (base, auth, the API client);
 * these only render it. test/ui-parity.test.ts keeps every layer's files and exports identical across libraries.
 */
export const UI_LAYERS: Readonly<Record<UiLibrary, Readonly<{ app: Files; auth: Files; api: Files }>>> = {
  prism: {
    app: TEMPLATE_FILES["ui-prism"],
    auth: TEMPLATE_FILES["auth-ui-prism"],
    api: TEMPLATE_FILES["web-api-ui-prism"],
  },
  shadcn: {
    // CLI output (sync:shadcn) plus the hand-written pages that use it.
    app: { ...TEMPLATE_FILES["ui-shadcn"], ...TEMPLATE_FILES["ui-shadcn-app"] },
    auth: TEMPLATE_FILES["auth-ui-shadcn"],
    api: TEMPLATE_FILES["web-api-ui-shadcn"],
  },
};

/**
 * Paths in the web app each library's CLI writes (prism sync, shadcn add/init): lint and format tools skip them, so
 * a CLI update never fails your checks. Directories without a trailing slash; any depth (apps/web/... too).
 */
export const UI_GENERATED_PATHS: Readonly<Record<UiLibrary, readonly string[]>> = {
  prism: ["src/components/ui", "prism.json"],
  shadcn: ["src/components/ui", "components.json", "src/lib/utils.ts", "src/app/globals.css"],
};

/** "Prism's components in `src/components/ui` are excluded (...)": the lint READMEs' last sentence. */
export const UI_LINT_NOTE: Readonly<Record<UiLibrary, string>> = {
  prism: "Prism's components in `src/components/ui` are excluded (`prism sync` rewrites them).",
  shadcn:
    "shadcn/ui's files (`src/components/ui`, `src/lib/utils.ts`, `src/app/globals.css`, `components.json`) are\nexcluded: `shadcn add` writes them in its own style.",
};

/**
 * The README's UI section. In a Turborepo the library's CLI must run in apps/web: from the root it finds no
 * components.json / prism.json and starts a new project there.
 */
export function readmeUi(config: ProjectConfig, intro: string): string {
  if (config.layout !== "turborepo") return intro;
  return `${intro}\n\nIn this monorepo the components are in \`apps/web\`: run these commands from there (\`cd apps/web\`).`;
}
