import type { Module } from "@defied-forge/generator";
import { readmeUi, UI_LAYERS } from "../ui";

const README_UI = `Components live in \`src/components/ui\` as source: they are yours to edit. They come from
[Defied Prism](https://www.npmjs.com/package/@defied/prism-cli); add more with \`npx @defied/prism-cli add <name>\`.
Import them from \`@/components/ui\`.`;

/** Defied Prism (the default): the component snapshot (sync:prism), its tokens, and the pages drawn with it. */
export const uiPrism: Module = {
  id: "ui/prism",
  when: (config) => config.ui === "prism",
  implements: () => ["ui:prism"],
  files: { web: UI_LAYERS.prism.app },
  slots: (config) => ({ "readme-ui": readmeUi(config, README_UI) }),
  packageJson: {
    web: { dependencies: ["@defied/prism-core", "@defied/prism-react", "@defied/prism-tokens"] },
  },
};
