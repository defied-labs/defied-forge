import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { UiLibrary } from "@defied-forge/stack-config";
import { collectTemplateFiles } from "./embed.ts";
import { filesHash } from "./files-hash.ts";

/**
 * Build-time only: src/ui.lock.json holds the hash of what each UI library's CLI wrote into templates/ui-<library>.
 * Only the sync scripts write it, so a component edited by hand fails the templates test, offline. Whether the CLIs
 * still write the same files is sync-snapshots.yml's weekly question.
 */
const TEMPLATES = fileURLToPath(new URL("../templates", import.meta.url));
const LOCK = fileURLToPath(new URL("./ui.lock.json", import.meta.url));

/** What the CLI writes in the library's template folder; the rest is hand-written (Prism's barrel, layout, home page). */
const VENDORED: Readonly<Record<UiLibrary, (path: string) => boolean>> = {
  prism: (path) => path === "prism.json" || /^src\/components\/ui\/.*\.tsx$/.test(path),
  shadcn: () => true,
};

/** The lock's hash for a library, from the files of its template folder (paths relative to it). */
export function uiHash(library: UiLibrary, files: Readonly<Record<string, string>>): string {
  return filesHash(Object.fromEntries(Object.entries(files).filter(([path]) => VENDORED[library](path))));
}

/** Records what a sync just wrote. The other library's entry stays. */
export function writeUiLock(library: UiLibrary): void {
  const files = collectTemplateFiles(TEMPLATES)[`ui-${library}`] ?? {};
  const lock = JSON.parse(readFileSync(LOCK, "utf8")) as Record<UiLibrary, string>;
  writeFileSync(LOCK, `${JSON.stringify({ ...lock, [library]: uiHash(library, files) }, null, 2)}\n`);
}
