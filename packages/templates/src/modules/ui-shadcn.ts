import type { Module } from "@defied-forge/generator";
import type { ProjectConfig } from "@defied-forge/stack-config";
import { PACKAGE_MANAGERS } from "../package-managers";
import { webPrefix } from "../stack-facts";
import { readmeUi, UI_LAYERS } from "../ui";

const readmeUiText = (
  config: ProjectConfig,
) => `Components live in \`${webPrefix(config)}src/components/ui\` as source: they are yours to edit. They come from
[shadcn/ui](https://ui.shadcn.com) (Radix primitives); add more with \`${PACKAGE_MANAGERS[config.packageManager].exec} shadcn add <name>\`, which also updates
\`${webPrefix(config)}src/app/globals.css\` (the theme) and \`${webPrefix(config)}components.json\`. Import each from its file, e.g. \`@/components/ui/button\`.`;

/**
 * shadcn/ui: the CLI snapshot (sync:shadcn) and the pages drawn with it. Dependencies are exactly what the pinned CLI
 * adds; `shadcn` is a dev dependency because globals.css imports its tailwind.css.
 */
export const uiShadcn: Module = {
  id: "ui/shadcn",
  when: (config) => config.ui === "shadcn",
  implements: () => ["ui:shadcn"],
  files: { web: UI_LAYERS.shadcn.app },
  slots: (config) => ({ "readme-ui": readmeUi(config, readmeUiText(config)) }),
  packageJson: {
    web: {
      dependencies: ["class-variance-authority", "cn", "lucide-react", "next-themes", "radix-ui", "sonner"],
      devDependencies: ["shadcn", "tw-animate-css"],
    },
  },
};
