import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { VERSIONS } from "../src/versions";

// The generated shadcn layout (copied verbatim): its Toaster overrides sonner's rich-color text variables.
const layout = readFileSync(new URL("../templates/ui-shadcn-app/src/app/layout.tsx", import.meta.url), "utf8");

// sonner 2.0.8 dist/styles.css, [data-sonner-theme='light'] rich colors: background and the text it ships.
const SONNER_LIGHT = {
  success: { bg: [143, 85, 96], text: [140, 100, 27] },
  info: { bg: [208, 100, 97], text: [210, 92, 45] },
  warning: { bg: [49, 100, 97], text: [31, 92, 45] },
  error: { bg: [359, 100, 97], text: [360, 100, 45] },
} as const;
const TYPES = Object.keys(SONNER_LIGHT) as (keyof typeof SONNER_LIGHT)[];

type Hsl = readonly [number, number, number];

function rgb([h, s, l]: Hsl): number[] {
  const a = (s / 100) * Math.min(l / 100, 1 - l / 100);
  const channel = (n: number) => {
    const k = (n + h / 30) % 12;
    return l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return [channel(0), channel(8), channel(4)];
}

function luminance(color: Hsl): number {
  const [r = 0, g = 0, b = 0] = rgb(color).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: Hsl, b: Hsl): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return ((hi ?? 0) + 0.05) / ((lo ?? 0) + 0.05);
}

/** The light-mode text color the layout sets for a toast type (the class without the dark: prefix). */
function lightText(type: string): Hsl | undefined {
  const match = layout.match(new RegExp(`(?<!dark:)\\[--${type}-text:hsl\\((\\d+),(\\d+)%,(\\d+)%\\)\\]`));
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : undefined;
}

describe("shadcn toasts (sonner richColors): WCAG AA text in light mode", () => {
  it("measures against the sonner version the template pins", () => {
    // A new sonner may ship other colors: re-measure, update SONNER_LIGHT, then this pin.
    expect(VERSIONS.sonner).toBe("2.0.8");
  });

  it("sonner's own light text is under AA for every type (why the layout overrides them)", () => {
    for (const type of TYPES) expect(contrast(SONNER_LIGHT[type].text, SONNER_LIGHT[type].bg), type).toBeLessThan(4.5);
  });

  it.each(TYPES)("%s: the layout's light text reaches 4.5:1, and dark mode keeps sonner's value", (type) => {
    const text = lightText(type);
    expect(text, `no light --${type}-text override`).toBeDefined();
    expect(contrast(text ?? [0, 0, 0], SONNER_LIGHT[type].bg)).toBeGreaterThanOrEqual(4.5);
    expect(layout).toMatch(new RegExp(`dark:\\[--${type}-text:hsl\\(`));
  });
});
