import { contrast } from "@defied/prism-tokens";
import { BRAND_PRIMARY, brandTheme } from "@defied-forge/brand";
import { describe, expect, it } from "vitest";
import {
  detectThemeName,
  MIN_TEXT_CONTRAST,
  MIN_UI_CONTRAST,
  resolvePalette,
  STATUS_TONES,
  THEME_NAMES,
  TONES,
} from "../src/index.js";

describe("resolvePalette", () => {
  it.each(THEME_NAMES)("every %s tone reaches WCAG AA against the theme background", (theme) => {
    const palette = resolvePalette(theme);
    for (const tone of TONES) {
      const ratio = contrast(palette.tones[tone], palette.background);
      expect(ratio, `${theme}.${tone} = ${palette.tones[tone]}`).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
    }
  });

  it.each(THEME_NAMES)("%s borders reach 3:1 and badge text reaches AA on its fill", (theme) => {
    const palette = resolvePalette(theme);
    expect(contrast(palette.border, palette.background)).toBeGreaterThanOrEqual(MIN_UI_CONTRAST);
    for (const tone of [...STATUS_TONES, "accent"] as const) {
      const { fill, onFill } = palette.fills[tone];
      expect(contrast(onFill, fill), `${theme}.fills.${tone}`).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
    }
  });

  it("maps each tone to its own brand token (light status tokens already pass AA, so they are used verbatim)", () => {
    const { tones, fills } = resolvePalette("light");
    const t = brandTheme("light");
    // Raw mint is unreadable on white: the accent tone must be a darkened mint, not the token.
    expect(contrast(BRAND_PRIMARY, t.bg)).toBeLessThan(MIN_TEXT_CONTRAST);
    expect(tones.accent).not.toBe(BRAND_PRIMARY);
    expect(tones).toEqual({
      text: t.fg,
      muted: t["muted-fg"],
      accent: tones.accent,
      info: t["info-solid"],
      success: t["success-solid"],
      warning: t["warning-solid"],
      danger: t["danger-solid"],
    });
    expect(fills.info).toEqual({ fill: t["info-solid"], onFill: t["solid-fg"] });
    expect(fills.danger).toEqual({ fill: t["danger-solid"], onFill: t["solid-fg"] });
  });

  it("is derived from the brand theme, not hardcoded colors", () => {
    const light = resolvePalette("light");
    const dark = resolvePalette("dark");
    expect(light.background).toBe(brandTheme("light").bg);
    expect(dark.background).toBe("#1a1a1a");
    expect(dark.tones.accent).toBe(BRAND_PRIMARY); // mint already reads fine on #1a1a1a
    expect(light.tones.text).toBe(brandTheme("light").fg);
    expect(dark.fills.accent).toEqual({ fill: BRAND_PRIMARY, onFill: brandTheme("dark")["primary-fg"] });
    expect(light.tones.accent).not.toBe(dark.tones.accent);
  });

  it("returns an immutable palette", () => {
    const palette = resolvePalette("dark");
    expect(Object.isFrozen(palette)).toBe(true);
    expect(Object.isFrozen(palette.tones)).toBe(true);
    expect(Object.isFrozen(palette.fills)).toBe(true);
    expect(Object.isFrozen(palette.fills.accent)).toBe(true);
    expect(() => {
      (palette.tones as Record<string, string>).accent = "#000000";
    }).toThrow(TypeError);
  });
});

describe("detectThemeName", () => {
  it("prefers the explicit choice", () => {
    expect(detectThemeName({ DEFIED_THEME: "dark" }, "light")).toBe("light");
  });

  it("rejects an unknown explicit theme instead of silently falling back", () => {
    expect(() => detectThemeName({}, "solarized")).toThrow(/Unknown theme "solarized" in --theme/);
    expect(() => detectThemeName({ DEFIED_THEME: "Light" })).toThrow(/Unknown theme "Light" in DEFIED_THEME/);
  });

  it("reads DEFIED_THEME, then COLORFGBG, then defaults to dark", () => {
    expect(detectThemeName({ DEFIED_THEME: "light", COLORFGBG: "15;0" })).toBe("light");
    expect(detectThemeName({ COLORFGBG: "0;15" })).toBe("light");
    expect(detectThemeName({ COLORFGBG: "0;default;7" })).toBe("light");
    expect(detectThemeName({ COLORFGBG: "15;0" })).toBe("dark");
    expect(detectThemeName({ COLORFGBG: "garbage" })).toBe("dark");
    expect(detectThemeName({ DEFIED_THEME: "" })).toBe("dark");
    expect(detectThemeName({})).toBe("dark");
  });
});
