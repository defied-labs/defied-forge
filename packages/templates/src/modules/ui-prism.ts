import type { Module } from "@defied-forge/generator";

/**
 * Defied Prism (the default UI library). Its components and tokens still ship with `base`; this module claims the
 * `ui:prism` selection so it is reported as generated. The shadcn/ui layer moves Prism's files here.
 */
export const uiPrism: Module = {
  id: "ui/prism",
  when: (config) => config.ui === "prism",
  implements: () => ["ui:prism"],
};
