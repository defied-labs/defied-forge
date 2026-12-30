import { describe, expect, it } from "vitest";
import { parseForgeJson, writerWarning } from "../src/forge-json.js";

const file = (extra: Record<string, unknown>) =>
  JSON.stringify({
    version: 1,
    name: "shop",
    layout: "single",
    backend: "next",
    database: "none",
    auth: "none",
    addons: [],
    lint: "biome",
    packageManager: "pnpm",
    ...extra,
  });

const writerOf = (generator: unknown) => {
  const parsed = parseForgeJson(file({ generator }));
  if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
  return parsed.value.writer;
};

describe("the version that wrote forge.json", () => {
  it("is read from the generator field", () => {
    expect(writerOf("@defied/forge-cli@0.1.7")).toBe("0.1.7");
    expect(writerOf("@defied/forge-cli@10.20.30")).toBe("10.20.30");
  });

  // The file may come from anyone: only a plain version of this CLI is ever repeated.
  it.each([
    [undefined],
    [""],
    ["my own script"],
    ["@defied/forge-cli@dev"],
    ["@defied/forge-cli@0.1"],
    ["@defied/forge-cli@0.1.7 && calc"],
    ["@defied/forge-cli@0.1.7\nrun npx evil"],
    ["@defied/forge-cli@0.1.7\n"],
    ["@defied/forge-cli@run npx evil 0.1.7"],
    ["@defied/forge-cli@000.001.007"],
    // As long as the real package name, so skipping the name check would find the version.
    ["@hacker/forge-cli@0.1.7"],
    ["x@defied/forge-cli@0.1.7"],
    [`@defied/forge-cli@0.1.${"9".repeat(400)}`],
  ])("is unknown for %j", (generator) => {
    expect(writerOf(generator)).toBeUndefined();
  });

  it("must be text when present", () => {
    expect(parseForgeJson(file({ generator: 3 })).ok).toBe(false);
  });
});

describe("writerWarning", () => {
  it.each([
    ["0.2.0", "0.2.0"],
    [undefined, "0.2.0"],
    ["0.1.7", "dev"],
  ])("says nothing for %s read by %s", (writer, current) => {
    expect(writerWarning(writer, current)).toBeUndefined();
  });

  it.each([
    ["0.1.7", "0.2.0"],
    ["0.2.9", "0.2.10"],
    ["0.9.0", "0.10.0"],
    ["9.9.9", "10.0.0"],
  ])("says some files may differ when %s, older than %s, wrote the file", (writer, current) => {
    expect(writerWarning(writer, current)).toBe(
      `forge.json was written by Forge ${writer}, this is ${current}: some files may differ from the original project.`,
    );
  });

  it.each([
    ["0.2.10", "0.2.9"],
    ["0.10.0", "0.9.0"],
    ["10.0.0", "9.9.9"],
  ])("asks to update Forge when %s, newer than %s, wrote the file", (writer, current) => {
    expect(writerWarning(writer, current)).toBe(
      `forge.json was written by Forge ${writer}, newer than this one (${current}). Update Forge to get the same files.`,
    );
  });
});

describe("another format version", () => {
  it("asks to update Forge only when the file is newer", () => {
    expect(parseForgeJson(file({ version: 2 }))).toEqual({
      ok: false,
      errors: ["forge.json has version 2; this CLI reads version 1. Update Forge to read it."],
    });
    for (const version of [0, 1.5, "2", null])
      expect(parseForgeJson(file({ version }))).toEqual({
        ok: false,
        errors: [`forge.json has version ${JSON.stringify(version)}; this CLI reads version 1.`],
      });
    // JSON.parse reads 1e999 as Infinity.
    const infinite = parseForgeJson(file({}).replace('"version":1', '"version":1e999'));
    expect(!infinite.ok && infinite.errors[0]).not.toContain("Update Forge");
  });
});
