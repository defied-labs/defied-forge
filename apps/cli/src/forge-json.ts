import { FORGE_JSON_VERSION, forgeJsonSchema, type ProjectConfig, type Result } from "@defied-forge/stack-config";
import { VERSION } from "./meta.js";

/**
 * forge.json v1 is a public format (defined in @defied-forge/stack-config, published as a JSON Schema on the site):
 * `forge generate` reads back what `forge create` wrote. Any change to its shape needs a version bump and a migration.
 */
export const CONFIG_FILE = "forge.json";
export { FORGE_JSON_VERSION };
/** Far above any real config; stops a huge file from being read into memory. */
export const MAX_FORGE_JSON_BYTES = 64 * 1024;

export function forgeJson(config: ProjectConfig): string {
  return `${JSON.stringify({ version: FORGE_JSON_VERSION, generator: `@defied/forge-cli@${VERSION}`, ...config }, null, 2)}\n`;
}

/** Validates forge.json text: JSON, then version 1 (with a clear message), then the full strict v1 schema and its rules. */
export function parseForgeJson(text: string): Result<ProjectConfig> {
  let data: unknown;
  try {
    // Windows PowerShell 5 writes UTF-8 with a BOM.
    data = JSON.parse(text.replace(/^﻿/, ""));
  } catch {
    return { ok: false, errors: [`${CONFIG_FILE} is not valid JSON.`] };
  }
  if (typeof data !== "object" || data === null || Array.isArray(data)) {
    return { ok: false, errors: [`${CONFIG_FILE} must contain a JSON object.`] };
  }
  const { version } = data as Record<string, unknown>;
  if (version !== FORGE_JSON_VERSION) {
    return {
      ok: false,
      errors: [`${CONFIG_FILE} has version ${JSON.stringify(version)}; this CLI reads version ${FORGE_JSON_VERSION}.`],
    };
  }
  const parsed = forgeJsonSchema.safeParse(data);
  if (parsed.success) {
    const { version: _version, generator: _generator, ...config } = parsed.data;
    return { ok: true, value: config };
  }
  return {
    ok: false,
    errors: parsed.error.issues.map((issue) => {
      const field = issue.path.join(".");
      return `${CONFIG_FILE}: ${field ? `"${field}": ` : ""}${issue.message}`;
    }),
  };
}
