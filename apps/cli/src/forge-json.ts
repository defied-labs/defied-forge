import { FORGE_JSON_VERSION, forgeJsonSchema, type ProjectConfig, type Result } from "@defied-forge/stack-config";
import { VERSION } from "./meta.js";

/**
 * forge.json v1 is a public format (defined in @defied-forge/stack-config, published as a JSON Schema on the site):
 * `forge generate` reads back what `forge create` wrote. What may change within a version is said there.
 */
export const CONFIG_FILE = "forge.json";
export { FORGE_JSON_VERSION };
/** Far above any real config; stops a huge file from being read into memory. */
export const MAX_FORGE_JSON_BYTES = 64 * 1024;

const GENERATOR_PREFIX = "@defied/forge-cli@";

export function forgeJson(config: ProjectConfig): string {
  return `${JSON.stringify({ version: FORGE_JSON_VERSION, generator: `${GENERATOR_PREFIX}${VERSION}`, ...config }, null, 2)}\n`;
}

/** What a forge.json says: the stack, and the Forge version that wrote it when `generator` names one. */
export type ForgeFile = Readonly<{ config: ProjectConfig; writer?: string }>;

const RELEASE = /^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/;

/** The version in `generator`, only when it is a plain release of this CLI: the file may come from anyone. */
function writerVersion(generator: string | undefined): string | undefined {
  if (!generator?.startsWith(GENERATOR_PREFIX)) return undefined;
  const version = generator.slice(GENERATOR_PREFIX.length);
  return RELEASE.test(version) ? version : undefined;
}

/**
 * What to tell someone whose forge.json was written by another Forge version: releases generate different files from the
 * same config. Undefined when there is nothing to compare. It never suggests running the old version: a file claiming
 * one could lead to a release with known problems.
 */
export function writerWarning(writer: string | undefined, current: string = VERSION): string | undefined {
  const written = RELEASE.exec(writer ?? "");
  const running = RELEASE.exec(current);
  if (!written || !running) return undefined;
  const difference = [1, 2, 3].map((part) => Number(written[part]) - Number(running[part])).find((step) => step !== 0);
  if (difference === undefined) return undefined;
  return difference > 0
    ? `${CONFIG_FILE} was written by Forge ${writer}, newer than this one (${current}). Update Forge to get the same files.`
    : `${CONFIG_FILE} was written by Forge ${writer}, this is ${current}: some files may differ from the original project.`;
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
export function parseForgeJson(text: string): Result<ForgeFile> {
  const result = parseUnsafe(text);
  return result.ok ? result : { ok: false, errors: result.errors.map(visibleControls) };
}

function parseUnsafe(text: string): Result<ForgeFile> {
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
    const update = Number.isInteger(version) && Number(version) > FORGE_JSON_VERSION ? " Update Forge to read it." : "";
    return {
      ok: false,
      errors: [
        `${CONFIG_FILE} has version ${JSON.stringify(version)}; this CLI reads version ${FORGE_JSON_VERSION}.${update}`,
      ],
    };
  }
  const parsed = forgeJsonSchema.safeParse(data);
  if (parsed.success) {
    const { $schema: _schema, version: _version, generator, ...config } = parsed.data;
    return { ok: true, value: { config, writer: writerVersion(generator) } };
  }
  return {
    ok: false,
    errors: parsed.error.issues.map((issue) => {
      const field = issue.path.join(".");
      return `${CONFIG_FILE}: ${field ? `"${field}": ` : ""}${issue.message}`;
    }),
  };
}
