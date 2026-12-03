import type { Files } from "@defied-forge/generator";
import { UI_LIBRARIES } from "@defied-forge/stack-config";
import { describe, expect, it } from "vitest";
import { UI_GENERATED_PATHS, UI_LAYERS } from "../src/ui";

/** Paths any library's CLI owns: they legitimately differ (prism.json vs components.json, component files...). */
const CLI_OWNED = [...new Set(Object.values(UI_GENERATED_PATHS).flat())];
const isCliOwned = (path: string) => CLI_OWNED.some((owned) => path === owned || path.startsWith(`${owned}/`));

function handWritten(files: Files): string[] {
  return Object.keys(files)
    .filter((path) => !isCliOwned(path))
    .sort();
}

/** Names a file exports (functions, consts, types), sorted: what the shared modules can rely on. */
function exportsOf(source: string): string[] {
  return [...source.matchAll(/^export (?:default )?(?:async )?(?:function|const|type) (\w+)/gm)]
    .map((match) => match[1] ?? "")
    .sort();
}

const slotsOf = (source: string) => [...source.matchAll(/forge:slot ([\w-]+)/g)].map((match) => match[1]).sort();

const [reference, ...others] = UI_LIBRARIES;

describe.each(["app", "auth", "api"] as const)("UI layer %s", (layer) => {
  const base = UI_LAYERS[reference][layer];

  it.each(others)(`%s ships the same hand-written files as ${reference}, with the same exports and slots`, (ui) => {
    const files = UI_LAYERS[ui][layer];
    expect(handWritten(files)).toEqual(handWritten(base));
    for (const path of handWritten(base)) {
      expect(exportsOf(files[path] ?? ""), path).toEqual(exportsOf(base[path] ?? ""));
      expect(slotsOf(files[path] ?? ""), path).toEqual(slotsOf(base[path] ?? ""));
    }
  });

  it.each(UI_LIBRARIES)("%s exports something from every hand-written file (the check above is not vacuous)", (ui) => {
    const files = UI_LAYERS[ui][layer];
    expect(handWritten(files).length).toBeGreaterThan(0);
    for (const path of handWritten(files).filter((file) => /\.tsx?$/.test(file))) {
      expect(exportsOf(files[path] ?? "").length, path).toBeGreaterThan(0);
    }
  });
});

it("every library ships a globals.css for layout.tsx to import", () => {
  for (const ui of UI_LIBRARIES) expect(Object.keys(UI_LAYERS[ui].app), ui).toContain("src/app/globals.css");
});
