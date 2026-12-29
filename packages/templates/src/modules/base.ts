import type { Module } from "@defied-forge/generator";
import { TEMPLATE_FILES } from "../generated/files";
import { readmeClone, readmeDev } from "../readme";
import { outputFolders } from "../stack-facts";

/**
 * Node versions generated projects run on: 22.13+ (not 23, end of life) or 24+, as ESLint's own packages
 * (@eslint/config-helpers, @eslint/core) and other current tools declare.
 */
export const NODE_ENGINES = "^22.13.0 || >=24";

/** Next.js App Router + TypeScript + Tailwind v4. Always selected; the pages and components come from a ui/* module. */
export const base: Module = {
  id: "base",
  when: () => true,
  // The API comes from the backend modules (backends.ts).
  implements: () => ["layout:single"],
  files: { root: TEMPLATE_FILES["base-root"], web: TEMPLATE_FILES.base },
  // A slot with nothing to say stays unfilled: an empty fill would leave a blank line.
  slots: (config) =>
    Object.fromEntries(
      Object.entries({
        "readme-dev": readmeDev(config),
        "readme-clone": readmeClone(config),
        "gitignore-output": outputFolders(config, ["out", "dist", "coverage"]),
      }).filter(([, text]) => text),
    ),
  packageJson: {
    web: {
      fields: { type: "module", engines: { node: NODE_ENGINES } },
      scripts: {
        // This machine only: next dev listens on every interface by default, with rate limiting and auth checks off.
        dev: "next dev -H localhost",
        build: "next build",
        start: "next start",
        "check-types": "next typegen && tsc --noEmit",
      },
      dependencies: ["next", "react", "react-dom"],
      devDependencies: [
        "typescript",
        "@types/node",
        "@types/react",
        "@types/react-dom",
        "tailwindcss",
        "@tailwindcss/postcss",
      ],
    },
  },
};
