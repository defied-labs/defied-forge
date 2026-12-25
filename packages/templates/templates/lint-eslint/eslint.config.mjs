import { fileURLToPath } from "node:url";
import { includeIgnoreFile } from "@eslint/config-helpers";
import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";
import prettier from "eslint-config-prettier/flat";

export default defineConfig([
  ...nextVitals,
  ...nextTypescript,
  // Formatting is Prettier's job: turn off the stylistic rules that would fight it.
  prettier,
  // What git ignores (coverage, build output, local databases) isn't linted either.
  // forge:slot eslint-gitignore
  // UI components are your UI library's CLI output (prism sync, shadcn add); build output isn't yours to lint.
  globalIgnores([
    ".next/**",
    "out/**",
    "next-env.d.ts",
    // forge:slot eslint-ui-ignores
  ]),
]);
