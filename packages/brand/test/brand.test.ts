import { checkContrast, contrast, themes } from "@defied/prism-tokens";
import { describe, expect, it } from "vitest";
import { BRAND_PRIMARY, brandTheme, brandThemeCss } from "../src";

describe("brand", () => {
  it("re-themes Prism with the mint primary in both themes", () => {
    expect(brandTheme("light").primary).toBe(BRAND_PRIMARY);
    expect(brandTheme("dark").primary).toBe(BRAND_PRIMARY);
    expect(themes.light.primary).not.toBe(BRAND_PRIMARY); // proves the override is doing the work
  });

  it.each(["light", "dark"] as const)("%s theme has zero WCAG contrast issues", (theme) => {
    expect(checkContrast(theme, brandTheme(theme))).toEqual([]);
  });

  it("darkens the mint for links on white, where raw mint is unreadable", () => {
    const light = brandTheme("light");
    expect(contrast(BRAND_PRIMARY, light.bg)).toBeLessThan(4.5);
    expect(contrast(light.link, light.bg)).toBeGreaterThanOrEqual(4.5);
  });

  it("generates theme CSS with no issues", () => {
    const { css, issues } = brandThemeCss();
    expect(issues).toEqual([]);
    expect(css).toContain(`--prism-color-primary: ${BRAND_PRIMARY}`);
    expect(css).toContain("--prism-color-bg: #1a1a1a");
  });
});
