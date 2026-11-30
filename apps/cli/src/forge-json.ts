import { type ProjectConfig, type Result, projectConfigSchema } from "@defied-forge/stack-config";
import { VERSION } from "./meta.js";

/**
 * forge.json v1 is a public format: `forge generate` reads back what `forge create`
 * wrote. Any change to its shape needs a version bump and a migration.
 */
export const CONFIG_FILE = "forge.json";
export const FORGE_JSON_VERSION = 1;
/** Far above any real config; stops a huge file from being read into memory. */
export const MAX_FORGE_JSON_BYTES = 64 * 1024;

export function forgeJson(config: ProjectConfig): string {
  return `${JSON.stringify({ version: FORGE_JSON_VERSION, generator: `@defied/forge-cli@${VERSION}`, ...config }, null, 2)}\n`;
}

/** Validates forge.json text: JSON, version 1, then the full (strict) stack schema including compatibility rules. */
export function parseForgeJson(text: string): Result<ProjectConfig> {
  let data: unknown;
  try {
    // Windows PowerShell 5 writes UTF-8 with a BOM.
    data = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    return { ok: false, errors: [`${CONFIG_FILE} is not valid JSON.`] };
  }
  if (typeof data !== "object" || data === null || Array.isArray(data)) {
    return { ok: false, errors: [`${CONFIG_FILE} must contain a JSON object.`] };
  }
  const { version, generator, ...config } = data as Record<string, unknown>;
  if (version !== FORGE_JSON_VERSION) {
    return { ok: false, errors: [`${CONFIG_FILE} has version ${JSON.stringify(version)}; this CLI reads version ${FORGE_JSON_VERSION}.`] };
  }
  if (generator !== undefined && typeof generator !== "string") {
    return { ok: false, errors: [`${CONFIG_FILE}: "generator" must be a string.`] };
  }
  const parsed = projectConfigSchema.safeParse(config);
  if (parsed.success) return { ok: true, value: parsed.data };
  return {
    ok: false,
    errors: parsed.error.issues.map((issue) => {
      const field = issue.path.join(".");
      return `${CONFIG_FILE}: ${field ? `"${field}": ` : ""}${issue.message}`;
    }),
  };
}
