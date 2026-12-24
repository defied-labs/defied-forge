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

const NAMED_ESCAPES: Readonly<Record<string, string>> = { "\n": "\\n", "\r": "\\r", "\t": "\\t" };

/**
 * Characters that act instead of showing, as visible escapes: C0 controls, DEL and C1 controls (ESC, CSI...), line and
 * paragraph separators, bidi marks, embeddings and isolates (U+061C, U+200E/F, U+202A-E, U+2066-9), zero-width and
 * invisible ones (U+200B-D, U+2060-4, U+FEFF) and tag characters (U+E0000-E007F). Errors echo keys and values from
 * forge.json, which may come from anyone (a cloned repository): raw, they could clear the terminal, retitle it, reorder
 * or hide text.
 */
const ACTING_CHARACTERS =
  // biome-ignore lint/suspicious/noControlCharactersInRegex: matching control characters is the point.
  /[\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff\u{e0000}-\u{e007f}]/gu;

function visibleControls(text: string): string {
  return text.replace(ACTING_CHARACTERS, (char) => {
    const code = char.codePointAt(0) ?? 0;
    return (
      NAMED_ESCAPES[char] ?? (code > 0xffff ? `\\u{${code.toString(16)}}` : `\\u${code.toString(16).padStart(4, "0")}`)
    );
  });
}

/** Validates forge.json text: JSON, then version 1 (with a clear message), then the full strict v1 schema and its rules. */
export function parseForgeJson(text: string): Result<ProjectConfig> {
  const result = parseUnsafe(text);
  return result.ok ? result : { ok: false, errors: result.errors.map(visibleControls) };
}

function parseUnsafe(text: string): Result<ProjectConfig> {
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
