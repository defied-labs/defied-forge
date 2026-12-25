import { fileURLToPath } from "node:url";
import { includeIgnoreFile } from "@eslint/config-helpers";
import { defineConfig, globalIgnores } from "eslint/config";
import prettier from "eslint-config-prettier/flat";
import tseslint from "typescript-eslint";

export default defineConfig([
  ...tseslint.configs.recommended,
  // Formatting is Prettier's job: turn off the stylistic rules that would fight it.
  prettier,
  // What git ignores (coverage, build output) isn't linted either: the repository's .gitignore, read from its folder.
  includeIgnoreFile(fileURLToPath(new URL("../../.gitignore", import.meta.url)), { gitignoreResolution: true }),
  globalIgnores(["dist/**"]),
]);
