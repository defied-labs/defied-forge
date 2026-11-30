import type { Module } from "@defied-forge/generator";
import { TEMPLATE_FILES } from "../generated/files";

/** Next.js App Router + TypeScript + Tailwind v4 + the Prism component snapshot. Always selected. */
export const base: Module = {
  id: "base",
  when: () => true,
  implements: () => ["layout:single", "backend:next"],
  files: TEMPLATE_FILES.base,
  packageJson: {
    root: {
      fields: { type: "module", engines: { node: ">=22" } },
      scripts: {
        dev: "next dev",
        build: "next build",
        start: "next start",
        "check-types": "next typegen && tsc --noEmit",
      },
      dependencies: ["next", "react", "react-dom", "@defied/prism-core", "@defied/prism-react", "@defied/prism-tokens"],
      devDependencies: ["typescript", "@types/node", "@types/react", "@types/react-dom", "tailwindcss", "@tailwindcss/postcss"],
    },
  },
};
