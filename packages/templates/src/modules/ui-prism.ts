import type { Module } from "@defied-forge/generator";
import type { ProjectConfig } from "@defied-forge/stack-config";
import { PACKAGE_MANAGERS } from "../package-managers";
import { webPrefix } from "../stack-facts";
import { readmeUi, UI_LAYERS } from "../ui";
import { PRISM_CLI_VERSION } from "../versions";

/** The README's UI section: the add command uses this project's package runner and the Prism CLI that made the components. */
const readmeUiText = (
  config: ProjectConfig,
) => `Components live in \`${webPrefix(config)}src/components/ui\` as source: they are yours to edit. They come from
[Defied Prism](https://www.npmjs.com/package/@defied/prism-cli); add more with
\`${PACKAGE_MANAGERS[config.packageManager].dlx} @defied/prism-cli@${PRISM_CLI_VERSION} add <name>\` (the version that made these). Import them from
\`@/components/ui\`.`;

/** Defied Prism (the default): the component snapshot (sync:prism), its tokens, and the pages drawn with it. */
export const uiPrism: Module = {
  id: "ui/prism",
  when: (config) => config.ui === "prism",
  implements: () => ["ui:prism"],
  files: { web: UI_LAYERS.prism.app },
  slots: (config) => ({ "readme-ui": readmeUi(config, readmeUiText(config)) }),
  packageJson: {
    web: { dependencies: ["@defied/prism-core", "@defied/prism-react", "@defied/prism-tokens"] },
  },
};
