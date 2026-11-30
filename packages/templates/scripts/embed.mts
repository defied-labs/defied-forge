/**
 * Writes src/generated/files.ts from templates/**. Run after editing any template:
 *   pnpm --filter @defied-forge/templates embed
 * test/embed.test.ts fails if the committed module drifts from the folder.
 */
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { collectTemplateFiles, renderFilesModule } from "../src/embed.ts";

const root = fileURLToPath(new URL("../templates", import.meta.url));
const target = fileURLToPath(new URL("../src/generated/files.ts", import.meta.url));

writeFileSync(target, renderFilesModule(collectTemplateFiles(root)));
console.log(`Wrote ${target}`);
