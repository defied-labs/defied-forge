import { z } from "zod";
import { projectConfigShape, refineCompatibility, UI_LIBRARIES } from "./schema";

/**
 * forge.json, version 1: the public file format `forge create` writes at the project root and `forge generate`
 * reads back. It is a contract: a new value, or a new optional field whose absence means what older files already got,
 * keeps the version; removing a value, renaming a field or changing its meaning needs a new one (and a migration in the
 * CLI). The docs promise the same (apps/web/content/docs/configuration.mdx).
 */
export const FORGE_JSON_VERSION = 1;

export const forgeJsonSchema = z
  .object({
    $schema: z.string().describe("Address of this JSON Schema, for editors. Forge ignores it.").optional(),
    version: z.literal(FORGE_JSON_VERSION).describe("File format version."),
    generator: z
      .string()
      .describe('CLI package and version that wrote the file, e.g. "@defied/forge-cli@0.1.0".')
      .optional(),
    ...projectConfigShape,
    // Added within v1: optional, and absent means "prism" (what every earlier forge.json was generated with).
    ui: z.enum(UI_LIBRARIES).default("prism").describe('Component library. Absent means "prism".'),
  })
  .strict()
  .superRefine(refineCompatibility)
  .describe("Defied Forge project file: the stack a project was generated from.");

/**
 * JSON Schema (draft 2020-12) of forge.json v1, for editors and other tools. Field values, the name pattern and
 * "no unknown keys" are expressed; cross-field rules (e.g. NestJS needs Turborepo) only exist in the CLI's validation.
 * It describes the file as written ("input"): a field with a default may be left out.
 */
export function forgeJsonJsonSchema(): Record<string, unknown> {
  return {
    title: "forge.json (version 1)",
    ...z.toJSONSchema(forgeJsonSchema, { io: "input", unrepresentable: "any" }),
  };
}
