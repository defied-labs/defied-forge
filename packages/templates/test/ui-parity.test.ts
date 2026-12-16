import type { Files } from "@defied-forge/generator";
import { UI_LIBRARIES } from "@defied-forge/stack-config";
import { describe, expect, it } from "vitest";
import { TEMPLATE_FILES } from "../src/generated/files";
import { UI_GENERATED_PATHS, UI_LAYERS } from "../src/ui";

/** Paths any library's CLI owns: they legitimately differ (prism.json vs components.json, component files...). */
const CLI_OWNED = [...new Set(Object.values(UI_GENERATED_PATHS).flat())];
const under = (path: string, owned: string) => path === owned || path.startsWith(`${owned}/`);
const isCliOwned = (path: string) => CLI_OWNED.some((owned) => under(path, owned));

function handWritten(files: Files): string[] {
  return Object.keys(files)
    .filter((path) => !isCliOwned(path))
    .sort();
}

/** Names a file exports (declarations and `export { a, b as c }` lists), sorted: what shared modules rely on. */
function exportsOf(source: string): string[] {
  const declared = [
    ...source.matchAll(/^export (?:default )?(?:async )?(?:function|const|let|class|type|interface|enum) (\w+)/gm),
  ].map((match) => match[1] ?? "");
  const listed = [...source.matchAll(/^export (?:type )?\{([^}]*)\}/gm)].flatMap((match) =>
    (match[1] ?? "")
      .split(",")
      .map(
        (item) =>
          item
            .trim()
            .split(/\s+as\s+/)
            .at(-1) ?? "",
      )
      .filter(Boolean),
  );
  return [...declared, ...listed].sort();
}

const slotsOf = (source: string) => [...source.matchAll(/forge:slot ([\w-]+)/g)].map((match) => match[1]).sort();

const [reference, ...others] = UI_LIBRARIES;

describe("exportsOf", () => {
  it("sees declarations and export lists, renamed or not", () => {
    const source = "export function A() {}\nexport class B {}\nexport interface C {}\nexport { D, E as F }\n";
    expect(exportsOf(source)).toEqual(["A", "B", "C", "D", "F"]);
  });
});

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

  it.each(UI_LIBRARIES)(
    "%s hides only paths that its own CLI writes, or that every library ships (the merged list hides nothing else)",
    (ui) => {
      const files = Object.keys(UI_LAYERS[ui][layer]);
      const hidden = files.filter(isCliOwned);
      const notOwn = hidden.filter((path) => !UI_GENERATED_PATHS[ui].some((owned) => under(path, owned)));
      for (const path of notOwn) {
        for (const other of UI_LIBRARIES)
          expect(Object.keys(UI_LAYERS[other][layer]), `${ui}: ${path}`).toContain(path);
      }
    },
  );
});

describe("auth form", () => {
  const hook = TEMPLATE_FILES["auth-better-auth"]["src/components/auth/use-auth-form.ts"] ?? "";
  const returned =
    /return \{ ([^}]+) \};\s*\}\s*$/
      .exec(hook)?.[1]
      ?.split(",")
      .map((name) => name.trim()) ?? [];

  it("the hook returns what the forms draw", () => {
    expect(returned).toEqual(["copy: COPY[mode]", "error", "pending", "onSocial", "onSubmit"]);
  });

  it.each(UI_LIBRARIES)("%s draws every value the hook returns, and a button per OAuth provider", (ui) => {
    const form = UI_LAYERS[ui].auth["src/components/auth/auth-form.tsx"] ?? "";
    for (const name of ["copy", "error", "pending", "onSocial", "onSubmit"]) {
      expect(form, name).toMatch(new RegExp(`\\b${name}\\b[^]*\\b${name}\\b`)); // destructured, then used
    }
    expect(form).toContain("providers.map((provider)");
    expect(form).toContain("onSocial(provider)");
    expect(form).toContain("Continue with {PROVIDER_LABELS[provider]}");
  });
});

it("every library ships a globals.css for layout.tsx to import", () => {
  for (const ui of UI_LIBRARIES) expect(Object.keys(UI_LAYERS[ui].app), ui).toContain("src/app/globals.css");
});
