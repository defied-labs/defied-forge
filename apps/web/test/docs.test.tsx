import { readFileSync } from "node:fs";
import { COMPATIBILITY_RULES, FLAG_BY_FIELD, RUN_STEPS, STEPS } from "@defied-forge/stack-config";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { CompatibilityRules, RunOptionsTable, StackOptionsTable } from "@/components/docs/schema-docs";

describe("schema-generated docs blocks", () => {
  it("StackOptionsTable lists every flag and every value from the schema", () => {
    render(<StackOptionsTable />);
    for (const step of STEPS) {
      expect(screen.getByText(FLAG_BY_FIELD[step.field], { selector: "code" })).toBeInTheDocument();
      for (const choice of step.choices)
        expect(screen.getAllByText(choice.value, { selector: "code" }).length).toBeGreaterThan(0);
    }
  });

  it("RunOptionsTable lists both flags of every run option", () => {
    render(<RunOptionsTable />);
    for (const step of RUN_STEPS) {
      expect(screen.getAllByText(step.flag, { selector: "code" }).length).toBeGreaterThan(0);
      expect(screen.getAllByText(step.negatedFlag, { selector: "code" }).length).toBeGreaterThan(0);
    }
  });

  it("CompatibilityRules lists every rule", () => {
    render(<CompatibilityRules />);
    for (const rule of COMPATIBILITY_RULES) expect(screen.getByText(rule.summary)).toBeInTheDocument();
  });

  it("the forge.json page documents every field and links the published JSON Schema", async () => {
    const mdx = readFileSync(`${process.cwd()}/content/docs/configuration.mdx`, "utf8");
    expect(mdx).toContain("/schema/forge-v1.json");
    const { forgeJsonJsonSchema } = await import("@defied-forge/stack-config");
    const { properties } = forgeJsonJsonSchema() as { properties: Record<string, unknown> };
    for (const field of Object.keys(properties)) expect(mdx, field).toContain(`\`${field}\``);
  });

  it("serves the JSON Schema route from the same definition", async () => {
    const { GET } = await import("@/app/schema/forge-v1.json/route");
    const response = GET();
    expect(response.headers.get("content-type")).toBe("application/schema+json");
    const { forgeJsonJsonSchema } = await import("@defied-forge/stack-config");
    expect(await response.json()).toEqual(forgeJsonJsonSchema());
  });

  it("the forge create reference page actually renders both blocks", () => {
    const mdx = readFileSync(`${process.cwd()}/content/docs/cli/create.mdx`, "utf8");
    expect(mdx).toContain("<StackOptionsTable />");
    expect(mdx).toContain("<CompatibilityRules />");
    expect(mdx).toContain("<RunOptionsTable />");
  });
});
