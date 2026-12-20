/**
 * THIRD_PARTY_LICENSES.md for the published CLI (scripts/publish-cli.mjs): every package tsup bundles into dist/
 * (apps/cli/scripts/bundled.ts and their runtime dependencies, resolved from the real install) with its licence file.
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

/** THIRD_PARTY_LICENSES.md: one section per bundled name@version, sorted by name then version. */
export function thirdPartyLicenses(cliDir) {
  const packages = new Map();
  for (const [dir, manifest] of bundledClosure(cliDir)) {
    const key = `${manifest.name}@${manifest.version}`;
    // pnpm installs a package once per peer set: same name@version, same files.
    if (!packages.has(key)) packages.set(key, { manifest, text: licenseText(dir, manifest, key) });
  }
  const sorted = [...packages.values()].sort(
    (a, b) =>
      a.manifest.name.localeCompare(b.manifest.name, "en") ||
      a.manifest.version.localeCompare(b.manifest.version, "en", { numeric: true }),
  );
  const sections = sorted.map(
    ({ manifest, text }) =>
      `## ${manifest.name}@${manifest.version}\n\nLicense: ${licenseField(manifest) || "UNKNOWN"}\n\n\`\`\`\`text\n${text}\n\`\`\`\`\n`,
  );
  return [
    "# Third-party licenses\n",
    `@defied/forge-cli bundles these ${sorted.length} packages into dist/.\n`,
    ...sections,
  ].join("\n");
}
