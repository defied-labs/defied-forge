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
      for (const choice of step.choices) expect(screen.getAllByText(choice.value, { selector: "code" }).length).toBeGreaterThan(0);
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

  it("the forge create reference page actually renders both blocks", () => {
    const mdx = readFileSync(`${process.cwd()}/content/docs/cli/create.mdx`, "utf8");
    expect(mdx).toContain("<StackOptionsTable />");
    expect(mdx).toContain("<CompatibilityRules />");
    expect(mdx).toContain("<RunOptionsTable />");
  });
});
