import { describe, expect, it } from "vitest";
import {
  availableChoices,
  COMPATIBILITY_RULES,
  compatibilityIssues,
  FLAG_BY_FIELD,
  finalizeConfig,
  flagConflicts,
  missingFields,
  type PartialConfig,
  type ProjectConfig,
  parseFlags,
  reconcileConfig,
  STEPS,
  summarize,
  withDefaults,
} from "../src";

describe("parseFlags", () => {
  it("maps CLI flags onto config fields", () => {
    const result = parseFlags("shop", { db: "sqlite-drizzle", pm: "bun", addons: "docker, vitest" });
    expect(result).toEqual({
      ok: true,
      value: { name: "shop", database: "sqlite-drizzle", packageManager: "bun", addons: ["docker", "vitest"] },
    });
  });

  it("parses --lint and rejects unknown linters", () => {
    expect(parseFlags(undefined, { lint: "none" })).toEqual({ ok: true, value: { lint: "none" } });
    const bad = parseFlags(undefined, { lint: "tslint" });
    expect(bad.ok).toBe(false);
    if (bad.ok) return;
    expect(bad.errors).toEqual(['--lint: invalid value "tslint". Expected one of: biome, eslint, none.']);
  });

  it("treats --addons none as an empty list", () => {
    expect(parseFlags(undefined, { addons: "none" })).toEqual({ ok: true, value: { addons: [] } });
  });

  // 26/12: PowerShell reads `docker,vitest` as an array and pnpm's .ps1 shim passes it on joined with spaces.
  it.each(["docker,vitest", "docker vitest", "docker , vitest", " docker  vitest "])("reads --addons %j", (addons) => {
    expect(parseFlags(undefined, { addons })).toEqual({ ok: true, value: { addons: ["docker", "vitest"] } });
  });

  it.each(["", " ", ",", "docker,", "docker,,vitest", "docker none", "docker;vitest"])(
    "rejects --addons %j",
    (addons) => {
      expect(parseFlags(undefined, { addons }).ok).toBe(false);
    },
  );

  it("reports every bad flag at once, naming the flag the user typed", () => {
    const result = parseFlags("../evil", { db: "mongo", layout: "nx" });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors).toHaveLength(3);
    expect(result.errors.join("\n")).toMatch(/<project-name>/);
    expect(result.errors.join("\n")).toMatch(/--db: invalid value "mongo"/);
    expect(result.errors.join("\n")).toMatch(/--layout: invalid value "nx"/);
  });

  it.each(["../x", "a/b", "A", ".hidden", "_x", "node_modules", "", "x".repeat(215)])(
    "rejects unsafe project name %j",
    (name) => {
      expect(parseFlags(name, {}).ok).toBe(false);
    },
  );
});

describe("compatibility rules", () => {
  it("NestJS requires Turborepo", () => {
    expect(compatibilityIssues({ layout: "single", backend: "nestjs", database: "none", auth: "none" })).toHaveLength(
      1,
    );
    expect(
      compatibilityIssues({ layout: "turborepo", backend: "nestjs", database: "none", auth: "none" }),
    ).toHaveLength(0);
  });

  it("Better Auth requires a database", () => {
    expect(
      compatibilityIssues({ layout: "single", backend: "next", database: "none", auth: "better-auth" }),
    ).toHaveLength(1);
  });

  it("finalizeConfig rejects a conflicting complete config with the flag name", () => {
    const result = finalizeConfig({
      name: "shop",
      layout: "single",
      backend: "nestjs",
      ui: "prism",
      database: "none",
      auth: "better-auth",
      addons: [],
      lint: "biome",
      packageManager: "npm",
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors).toEqual([expect.stringMatching(/^--backend:/), expect.stringMatching(/^--auth:/)]);
  });
});

describe("withDefaults", () => {
  it("adapts defaults to what was decided instead of producing an invalid config", () => {
    expect(withDefaults({ name: "a", backend: "nestjs" }).layout).toBe("turborepo");
    expect(withDefaults({ name: "a", database: "none" }).auth).toBe("none");
    expect(withDefaults({ name: "a" })).toMatchObject({
      layout: "single",
      database: "postgres-drizzle",
      auth: "better-auth",
      lint: "biome",
    });
  });
});

/** Walks every path a user can take through the wizard, using only offered choices. */
function* wizardPaths(decided: PartialConfig, stepIndex = 0): Generator<PartialConfig> {
  const step = STEPS[stepIndex];
  if (!step) {
    yield decided;
    return;
  }
  if (step.multiple) {
    yield* wizardPaths({ ...decided, [step.field]: ["docker"] }, stepIndex + 1);
    return;
  }
  const offered = availableChoices(step, decided);
  expect(offered.length, `no choices offered for ${step.field} after ${JSON.stringify(decided)}`).toBeGreaterThan(0);
  for (const choice of offered) yield* wizardPaths({ ...decided, [step.field]: choice.value }, stepIndex + 1);
}

describe("wizard choices", () => {
  it("every path through the offered choices yields a valid config, and every valid config is reachable", () => {
    const reached = new Set<string>();
    for (const path of wizardPaths({ name: "shop" })) {
      const result = finalizeConfig(path);
      expect(result.ok, JSON.stringify(path)).toBe(true);
      const { layout, backend, database, auth } = path as ProjectConfig;
      reached.add([layout, backend, database, auth].join("/"));
    }
    // 2 layouts x 3 backends x 3 dbs x 2 auths = 36 combinations; the two rules exclude 11 of them.
    expect(reached.size).toBe(25);
    expect(reached.has("single/nestjs/postgres-drizzle/none")).toBe(false);
    expect(reached.has("turborepo/nestjs/none/none")).toBe(true);
  });

  it("hides layouts that conflict with a backend chosen via flag", () => {
    const layoutStep = STEPS.find((step) => step.field === "layout");
    expect(layoutStep && availableChoices(layoutStep, { backend: "nestjs" }).map((choice) => choice.value)).toEqual([
      "turborepo",
    ]);
  });

  it("missingFields lists only what flags did not decide, in wizard order", () => {
    expect(missingFields({ name: "x", database: "none", addons: [] })).toEqual([
      "layout",
      "backend",
      "ui",
      "auth",
      "lint",
      "packageManager",
    ]);
  });
});

describe("hardening", () => {
  it.each(["con", "nul", "aux.txt", "com1", "lpt9.js", "foo.", "a..", "favicon.ico"])(
    "rejects name %j that breaks on Windows or is reserved",
    (name) => {
      expect(parseFlags(name, {}).ok).toBe(false);
    },
  );

  it.each(["console", "conway", "my.app", "a1"])("still accepts ordinary name %j", (name) => {
    expect(parseFlags(name, {}).ok).toBe(true);
  });

  it("flagConflicts reports a rule only when every field it involves came from flags", () => {
    expect(flagConflicts({ backend: "nestjs" })).toEqual([]);
    expect(flagConflicts({ backend: "nestjs", layout: "single" })).toEqual([
      expect.stringMatching(/^--backend: NestJS/),
    ]);
    expect(flagConflicts({ auth: "better-auth", database: "none" })).toEqual([
      expect.stringMatching(/^--auth: Better Auth/),
    ]);
  });

  it("finalizeConfig rejects repeated addons", () => {
    const result = finalizeConfig({ ...withDefaults({ name: "a" }), addons: ["docker", "docker"] });
    expect(result.ok).toBe(false);
  });
});

describe("summarize", () => {
  it("is the exact recap the user confirms against", () => {
    expect(
      summarize({
        name: "shop",
        layout: "turborepo",
        backend: "hono",
        ui: "prism",
        database: "sqlite-drizzle",
        auth: "none",
        addons: [],
        lint: "none",
        packageManager: "bun",
      }),
    ).toEqual([
      { label: "Name", value: "shop" },
      { label: "Layout", value: "Turborepo" },
      { label: "Backend", value: "Hono" },
      { label: "UI library", value: "Defied Prism" },
      { label: "Database", value: "SQLite + Drizzle" },
      { label: "Authentication", value: "None" },
      { label: "Addons", value: "None" },
      { label: "Linter", value: "None" },
      { label: "Package manager", value: "bun" },
    ]);
  });
});

describe("reconcileConfig", () => {
  const valid: ProjectConfig = {
    name: "shop",
    layout: "turborepo",
    backend: "nestjs",
    ui: "prism",
    database: "postgres-drizzle",
    auth: "better-auth",
    addons: ["docker"],
    lint: "biome",
    packageManager: "pnpm",
  };

  it("leaves a valid config untouched (same object)", () => {
    expect(reconcileConfig(valid)).toBe(valid);
  });

  it("switching layout to single moves NestJS back to the default backend", () => {
    expect(reconcileConfig({ ...valid, layout: "single" })).toEqual({ ...valid, layout: "single", backend: "next" });
  });

  it("dropping the database turns auth off instead of failing", () => {
    expect(reconcileConfig({ ...valid, database: "none" })).toEqual({ ...valid, database: "none", auth: "none" });
  });

  it("always returns a config the schema accepts", () => {
    for (const path of wizardPaths({ name: "shop" })) {
      const full = path as ProjectConfig;
      for (const layout of ["single", "turborepo"] as const)
        for (const database of ["postgres-drizzle", "sqlite-drizzle", "none"] as const) {
          expect(finalizeConfig(reconcileConfig({ ...full, layout, database })).ok).toBe(true);
        }
    }
  });
});

describe("COMPATIBILITY_RULES", () => {
  it("each rule's summary names the flags it involves", () => {
    for (const rule of COMPATIBILITY_RULES) {
      for (const field of rule.involves) expect(rule.summary).toContain(FLAG_BY_FIELD[field]);
    }
  });
});
