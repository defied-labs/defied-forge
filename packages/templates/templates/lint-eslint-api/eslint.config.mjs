import { defineConfig, globalIgnores } from "eslint/config";
import prettier from "eslint-config-prettier/flat";
import tseslint from "typescript-eslint";

export default defineConfig([
  ...tseslint.configs.recommended,
  // Formatting is Prettier's job: turn off the stylistic rules that would fight it.
  prettier,
  globalIgnores(["dist/**"]),
]);
