import { GeneratorError } from "./types";

/**
 * `__name__` placeholders. Not `{{name}}`: that collides with JSX `style={{ ... }}`.
 * The pattern needs a lowercase start and closing `__`, so `__dirname`, `__filename`
 * and `__esModule` are never touched.
 */
const PLACEHOLDER = /__([a-z][a-zA-Z0-9]*)__/g;

export function interpolate(path: string, content: string, values: Readonly<Record<string, string>>): string {
  return content.replace(PLACEHOLDER, (token, name: string) => {
    // Own keys only: `__constructor__` must be an unknown placeholder, not Object.prototype.constructor.
    const value = Object.hasOwn(values, name) ? values[name] : undefined;
    if (typeof value !== "string") throw new GeneratorError(`${path}: unknown placeholder ${token}`);
    return value;
  });
}

/** `\r\n` -> `\n`: generated projects are LF (their .gitattributes and Biome both expect it). */
export function toLf(text: string): string {
  return text.replace(/\r\n/g, "\n");
}

const NAME = "([a-z][a-z0-9-]*)";
const JS_MARKERS = [
  new RegExp(`^([ \\t]*)//[ \\t]*forge:slot[ \\t]+${NAME}[ \\t]*$`),
  new RegExp(`^([ \\t]*)\\{?/\\*[ \\t]*forge:slot[ \\t]+${NAME}[ \\t]*\\*/\\}?[ \\t]*$`),
];
const CSS_MARKERS = [new RegExp(`^([ \\t]*)/\\*[ \\t]*forge:slot[ \\t]+${NAME}[ \\t]*\\*/[ \\t]*$`)];
const HASH_MARKERS = [new RegExp(`^([ \\t]*)#[ \\t]*forge:slot[ \\t]+${NAME}[ \\t]*$`)];
const HTML_MARKERS = [new RegExp(`^([ \\t]*)<!--[ \\t]*forge:slot[ \\t]+${NAME}[ \\t]*-->[ \\t]*$`)];

/**
 * A slot marker is a whole line holding only `forge:slot <name>` in the comment
 * syntax of that file type, with its closer: `// forge:slot imports` or
 * `{/* forge:slot body *\/}` in JS/TS, `/* forge:slot rules *\/` in CSS,
 * `# forge:slot services` in YAML/shell/Dockerfile, `<!-- forge:slot x -->` in
 * Markdown/HTML. So a Markdown heading `# forge:slot` is just text.
 * Known limit: a marker-shaped line inside a JS template literal is still a marker.
 */
function markerPatterns(path: string): readonly RegExp[] {
  const file = path.slice(path.lastIndexOf("/") + 1);
  const extension = file.includes(".") ? file.slice(file.lastIndexOf(".") + 1) : "";
  // biome.json is JSONC (comments allowed), unlike plain .json files.
  if (["ts", "tsx", "js", "jsx", "mjs", "cjs", "mts", "cts", "jsonc"].includes(extension) || file === "biome.json")
    return JS_MARKERS;
  if (["css", "scss"].includes(extension)) return CSS_MARKERS;
  if (
    ["yml", "yaml", "sh", "toml", "env", "example", "gitignore", "dockerignore", "prettierignore"].includes(
      extension,
    ) ||
    file === "Dockerfile" ||
    file.startsWith("Dockerfile.")
  ) {
    return HASH_MARKERS;
  }
  if (["md", "mdx", "html"].includes(extension)) return HTML_MARKERS;
  return [];
}

function matchMarker(line: string, patterns: readonly RegExp[]): { indent: string; name: string } | undefined {
  for (const pattern of patterns) {
    const match = pattern.exec(line);
    if (match) return { indent: match[1] ?? "", name: match[2] ?? "" };
  }
  return undefined;
}

/** Slot names declared in `content`, in order. A slot declared twice in one file is an error. */
export function findSlots(path: string, content: string): string[] {
  const patterns = markerPatterns(path);
  const names = content.split("\n").flatMap((line) => {
    const marker = matchMarker(line, patterns);
    return marker ? [marker.name] : [];
  });
  const repeated = names.find((name, index) => names.indexOf(name) !== index);
  if (repeated !== undefined) throw new GeneratorError(`${path}: slot "${repeated}" is declared twice`);
  return names;
}

/**
 * True when `text` contains anything that reads like a slot marker: any case, separator or comment syntax
 * (`forge-slot`, `Forge: Slot`). Only for a template's own text: a project may be called "forge-slot".
 */
export function containsMarker(text: string): boolean {
  return /forge[^a-z0-9\n]*slot/i.test(text);
}

/**
 * Replaces each marker line with its fills, re-indented to the marker's indentation.
 * Unfilled markers are removed with their line, so a project never ships `forge:slot`.
 */
export function fillSlots(path: string, content: string, fills: ReadonlyMap<string, readonly string[]>): string {
  const patterns = markerPatterns(path);
  return content
    .split("\n")
    .flatMap((line) => {
      const marker = matchMarker(line, patterns);
      if (!marker) return [line];
      const parts = fills.get(marker.name) ?? [];
      return parts.flatMap((part) =>
        toLf(part)
          .replace(/\n+$/, "")
          .split("\n")
          .map((fillLine) => (fillLine.trim() === "" ? "" : marker.indent + fillLine)),
      );
    })
    .join("\n");
}
