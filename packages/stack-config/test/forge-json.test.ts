import { describe, expect, it } from "vitest";
import {
  ADDONS,
  BACKENDS,
  DEFAULTS,
  FORGE_JSON_VERSION,
  forgeJsonJsonSchema,
  forgeJsonSchema,
  LINTERS,
  PACKAGE_MANAGERS,
} from "../src";

const valid = {
  version: 1,
  generator: "@defied/forge-cli@0.1.0",
  name: "shop",
  ...DEFAULTS,
  addons: [...DEFAULTS.addons],
};

describe("forge.json v1", () => {
  it("accepts what forge create writes, with or without the generator field", () => {
    expect(forgeJsonSchema.safeParse(valid).success).toBe(true);
    const { generator: _generator, ...withoutGenerator } = valid;
    expect(forgeJsonSchema.safeParse(withoutGenerator).success).toBe(true);
  });

  it("reads a file written before the ui field existed as Prism, and still checks ui when present", () => {
    const { ui: _ui, ...beforeUi } = valid;
    const parsed = forgeJsonSchema.safeParse(beforeUi);
    expect(parsed.success && parsed.data.ui).toBe("prism");
    expect(forgeJsonSchema.safeParse({ ...valid, ui: "shadcn" }).success).toBe(true);
    expect(forgeJsonSchema.safeParse({ ...valid, ui: "chakra" }).success).toBe(false);
  });

  it.each([
    ["another version", { ...valid, version: 2 }],
    ["an unknown key", { ...valid, extra: true }],
    ["a broken compatibility rule", { ...valid, layout: "single", backend: "nestjs" }],
    ["an unsafe name", { ...valid, name: "../x" }],
  ])("rejects %s", (_label, data) => {
    expect(forgeJsonSchema.safeParse(data).success).toBe(false);
  });

  it("publishes a JSON Schema with every field, the stack-config values and no unknown keys", () => {
    const schema = forgeJsonJsonSchema() as {
      title: string;
      type: string;
      required: string[];
      additionalProperties: boolean;
      properties: Record<string, { const?: number; enum?: string[]; pattern?: string; items?: { enum: string[] } }>;
    };
    expect(schema.title).toBe("forge.json (version 1)");
    expect(schema.additionalProperties).toBe(false);
    expect(schema.required).toEqual(
      expect.arrayContaining([
        "version",
        "name",
        "layout",
        "backend",
        "database",
        "auth",
        "addons",
        "lint",
        "packageManager",
      ]),
    );
    expect(schema.required).not.toContain("generator");
    expect(schema.properties.version?.const).toBe(FORGE_JSON_VERSION);
    expect(schema.properties.backend?.enum).toEqual([...BACKENDS]);
    expect(schema.properties.lint?.enum).toEqual([...LINTERS]);
    expect(schema.properties.packageManager?.enum).toEqual([...PACKAGE_MANAGERS]);
    expect(schema.properties.addons?.items?.enum).toEqual([...ADDONS]);
    expect(schema.properties.name?.pattern).toBeDefined();
  });
});
