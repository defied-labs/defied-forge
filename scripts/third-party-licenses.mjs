/**
 * THIRD_PARTY_LICENSES.md for the published CLI (scripts/publish-cli.mjs): every package tsup bundles into dist/
 * (apps/cli/scripts/bundled.ts and their runtime dependencies, resolved from the real install) with its licence file,
 * then the third-party template sources dist/ embeds (packages/templates/licenses/*.json, written by the sync scripts).
 * A licence outside ALLOWED_LICENSES, or none, fails the release.
 */
import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";

export const THIRD_PARTY_LICENSES = "THIRD_PARTY_LICENSES.md";

/**
 * Packages that ship no licence file and state their licence only in package.json: listed with that field and this
 * copyright line. Pinned by version, so an upgrade is checked again. Every other package without one fails the release.
 */
const NO_LICENSE_FILE = new Map([
  // MIT in package.json (author "Meta Open Source"); the tarball has no LICENSE, its source headers name the holder.
  ["yoga-layout@3.2.1", "Copyright (c) Meta Platforms, Inc. and affiliates."],
]);

const LICENSE_FILE = /^(licen[cs]e|copying)([.\-_].*)?$/i;

/** Permissive licences only: anything else (or no licence) needs a decision before it ships inside the CLI. */
export const ALLOWED_LICENSES = new Set(["MIT", "ISC", "Apache-2.0", "BSD-2-Clause", "BSD-3-Clause"]);

/**
 * Whether an SPDX expression is allowed: `OR` needs one allowed side, `AND` both, parentheses group. Anything else
 * (WITH exceptions, LicenseRef, stray characters such as a newline that would end up in the Markdown) is refused.
 */
const isAllowed = (field) => {
  if (!/^[A-Za-z0-9.+\-() ]+$/.test(field)) return false;
  const tokens = field.match(/\(|\)|[^\s()]+/g) ?? [];
  let at = 0;
  const fail = () => {
    throw new Error("not an SPDX expression");
  };
  const factor = () => {
    const token = tokens[at++];
    if (token === "(") {
      const value = expression();
      if (tokens[at++] !== ")") fail();
      return value;
    }
    if (token === undefined || ["AND", "OR", "WITH", ")"].includes(token)) fail();
    return ALLOWED_LICENSES.has(token);
  };
  const term = () => {
    let value = factor();
    while (tokens[at] === "AND") {
      at++;
      value = factor() && value;
    }
    return value;
  };
  const expression = () => {
    let value = term();
    while (tokens[at] === "OR") {
      at++;
      value = term() || value;
    }
    return value;
  };
  try {
    const value = expression();
    return at === tokens.length && value;
  } catch {
    return false;
  }
};

/** Throws unless `field` (a package.json licence) is allowlisted. */
export function checkLicense(key, field) {
  if (!field.trim()) throw new Error(`${key} has no licence in package.json`);
  if (!isAllowed(field))
    throw new Error(
      `${key} is bundled under licence ${JSON.stringify(field)}, not one of ${[...ALLOWED_LICENSES].join(", ")}`,
    );
}

const readJson = (file) => JSON.parse(readFileSync(file, "utf8"));

/** The BUNDLED list of apps/cli/scripts/bundled.ts (TypeScript, so read as text: one array of string literals). */
function bundledNames(cliDir) {
  const source = readFileSync(join(cliDir, "scripts", "bundled.ts"), "utf8");
  const list = /export const BUNDLED = \[([^\]]*)\]/.exec(source);
  const names = list ? [...list[1].matchAll(/"([^"]+)"/g)].map((match) => match[1]) : [];
  if (names.length === 0) throw new Error("apps/cli/scripts/bundled.ts: no `export const BUNDLED = [...]` list found");
  return names;
}

/** Where Node finds `name` from `dir`: the nearest node_modules/<name> up the tree, as a real path. */
function packageDir(dir, name) {
  for (let current = dir; ; current = dirname(current)) {
    const candidate = join(current, "node_modules", name);
    if (existsSync(join(candidate, "package.json"))) return realpathSync(candidate);
    if (dirname(current) === current) return undefined;
  }
}

/** The targets of an `exports` map that aren't reached through a "types" condition. */
const runtimeTargets = (exports, viaTypes = false) => {
  if (typeof exports === "string") return viaTypes ? [] : [exports];
  if (Array.isArray(exports)) return exports.flatMap((entry) => runtimeTargets(entry, viaTypes));
  if (exports && typeof exports === "object")
    return Object.entries(exports).flatMap(([key, value]) => runtimeTargets(value, viaTypes || key === "types"));
  return [];
};

/** A package that only ships type declarations (type-fest): nothing of it can end up in dist/. */
export const isTypeOnly = (manifest) =>
  manifest.main === undefined &&
  manifest.module === undefined &&
  manifest.exports !== undefined &&
  runtimeTargets(manifest.exports).length === 0;

/**
 * The installed packages bundled into dist/: BUNDLED, their dependencies, theirs... (optional ones when installed),
 * without type-only packages. test/bundle.test.ts checks it equals the npm packages in the build's inputs.
 */
export function bundledClosure(cliDir) {
  const found = new Map();
  const visit = (dir, names, required) => {
    for (const name of names) {
      const target = packageDir(dir, name);
      if (!target) {
        if (required) throw new Error(`${name} (needed from ${dir}) is not installed`);
        continue;
      }
      if (found.has(target)) continue;
      const manifest = readJson(join(target, "package.json"));
      if (isTypeOnly(manifest)) continue;
      found.set(target, manifest);
      visit(target, Object.keys(manifest.dependencies ?? {}), true);
      visit(target, Object.keys(manifest.optionalDependencies ?? {}), false);
    }
  };
  visit(cliDir, bundledNames(cliDir), true);
  return found;
}

const licenseField = (manifest) =>
  typeof manifest.license === "string"
    ? manifest.license
    : (manifest.license?.type ?? (manifest.licenses ?? []).map((entry) => entry.type ?? entry).join(" OR "));

const authorOf = ({ author }) =>
  typeof author === "string" ? author : [author?.name, author?.email && `<${author.email}>`].filter(Boolean).join(" ");

/** The licence text of one package: its own licence files, or (allowlisted) its package.json licence and author. */
function licenseText(dir, manifest, key) {
  const files = readdirSync(dir)
    .filter((file) => LICENSE_FILE.test(file))
    .sort();
  if (files.length > 0)
    return files.map((file) => readFileSync(join(dir, file), "utf8").replace(/\r\n?/g, "\n").trimEnd()).join("\n\n");
  if (!NO_LICENSE_FILE.has(key))
    throw new Error(`${key} is bundled into dist/ but ships no LICENSE/LICENCE/COPYING file (${dir})`);
  return `${licenseField(manifest)} (stated in package.json; the package ships no licence file)\nAuthor: ${authorOf(manifest) || "unknown"}\n${NO_LICENSE_FILE.get(key)}`;
}

/**
 * One section: "## heading", the licence, then the text in a code fence longer than any backtick run in it (four at
 * least, as before), so no licence text can close the fence and turn into Markdown. Heading and licence come from
 * package.json files and licenses/*.json (written by the sync job): plain characters on one line only.
 */
export function licenseSection(heading, license, text) {
  for (const [what, value] of [
    ["heading", heading],
    ["licence", license],
  ]) {
    if (/[\r\n]/.test(value)) throw new Error(`${what} ${JSON.stringify(value)} has a line break`);
    // npm names, versions and SPDX expressions only: no <, [, !, `, & or *, so nothing renders as HTML or a link.
    if (!/^[\w@ ./()+~:-]+$/.test(value))
      throw new Error(`${what} ${JSON.stringify(value)} has a character a licence heading doesn't need`);
  }
  const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length));
  const fence = "`".repeat(Math.max(4, longest + 1));
  return `## ${heading}\n\nLicense: ${license}\n\n${fence}text\n${text}\n${fence}\n`;
}

/**
 * The template sources dist/ embeds: packages/templates/licenses/*.json ({ name, from, license, text }), by file name.
 */
function embeddedSources(cliDir) {
  const dir = join(cliDir, "..", "..", "packages", "templates", "licenses");
  const files = existsSync(dir)
    ? readdirSync(dir)
        .filter((file) => file.endsWith(".json"))
        .sort()
    : [];
  if (files.length === 0) throw new Error(`no embedded template licences in ${dir}`);
  return files.map((file) => {
    const source = readJson(join(dir, file));
    checkLicense(`${source.name} (${source.from})`, source.license ?? "");
    if (!source.text?.trim()) throw new Error(`${file} has no licence text`);
    return licenseSection(
      `${source.name} (${source.from})`,
      source.license,
      source.text.replace(/\r\n?/g, "\n").trimEnd(),
    );
  });
}

/** THIRD_PARTY_LICENSES.md: one section per bundled name@version, sorted by name then version. */
export function thirdPartyLicenses(cliDir) {
  const packages = new Map();
  for (const [dir, manifest] of bundledClosure(cliDir)) {
    const key = `${manifest.name}@${manifest.version}`;
    // pnpm installs a package once per peer set: same name@version, same files.
    if (packages.has(key)) continue;
    checkLicense(key, licenseField(manifest));
    packages.set(key, { manifest, text: licenseText(dir, manifest, key) });
  }
  const sorted = [...packages.values()].sort(
    (a, b) =>
      a.manifest.name.localeCompare(b.manifest.name, "en") ||
      a.manifest.version.localeCompare(b.manifest.version, "en", { numeric: true }),
  );
  const sections = sorted.map(({ manifest, text }) =>
    licenseSection(`${manifest.name}@${manifest.version}`, licenseField(manifest), text),
  );
  return [
    "# Third-party licenses\n",
    `@defied/forge-cli bundles these ${sorted.length} packages into dist/.\n`,
    ...sections,
    "# Embedded template sources\n",
    "dist/ also embeds the project templates; these parts come from third-party sources.\n",
    ...embeddedSources(cliDir),
  ].join("\n");
}
