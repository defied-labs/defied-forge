import { ensureContrast, type ThemeName } from "@defied/prism-tokens";
import { brandTheme } from "@defied-forge/brand";

/** WCAG AA for normal text. Every foreground tone must clear this on the theme background. */
export const MIN_TEXT_CONTRAST = 4.5;
/** WCAG 1.4.11 for non-text UI such as borders. */
export const MIN_UI_CONTRAST = 3;

export const TONES = ["text", "muted", "accent", "info", "success", "warning", "danger"] as const;
export type Tone = (typeof TONES)[number];

export const STATUS_TONES = ["info", "success", "warning", "danger"] as const;
export type StatusTone = (typeof STATUS_TONES)[number];

export type CliPalette = Readonly<{
  theme: ThemeName;
  /** Terminal background the palette was resolved against (assumed: the terminal owns the real one). */
  background: string;
  /** Foreground colors, each guaranteed >= MIN_TEXT_CONTRAST against `background`. */
  tones: Readonly<Record<Tone, string>>;
  border: string;
  /** Solid fills (badges): `fill` behind `onFill` text. */
  fills: Readonly<Record<StatusTone | "accent", Readonly<{ fill: string; onFill: string }>>>;
}>;

export const THEME_NAMES: readonly ThemeName[] = ["dark", "light"];

export function isThemeName(value: unknown): value is ThemeName {
  return typeof value === "string" && (THEME_NAMES as readonly string[]).includes(value);
}

/**
 * Builds the terminal palette from the Defied brand (Prism tokens + brand overrides). Brand and status colors
 * are nudged until they reach AA against the theme background, so the CLI stays
 * readable even where the web palette relies on tinted surfaces terminals lack.
 */
export function resolvePalette(theme: ThemeName): CliPalette {
  const colors = brandTheme(theme);
  const background = colors.bg;
  const readable = (color: string): string => ensureContrast(color, background, MIN_TEXT_CONTRAST);

  return Object.freeze({
    theme,
    background,
    tones: Object.freeze({
      text: readable(colors.fg),
      muted: readable(colors["muted-fg"]),
      accent: readable(colors.primary),
      info: readable(colors["info-solid"]),
      success: readable(colors["success-solid"]),
      warning: readable(colors["warning-solid"]),
      danger: readable(colors["danger-solid"]),
    }),
    border: ensureContrast(colors["border-strong"], background, MIN_UI_CONTRAST),
    fills: Object.freeze({
      accent: Object.freeze({ fill: colors.primary, onFill: colors["primary-fg"] }),
      info: Object.freeze({ fill: colors["info-solid"], onFill: colors["solid-fg"] }),
      success: Object.freeze({ fill: colors["success-solid"], onFill: colors["solid-fg"] }),
      warning: Object.freeze({ fill: colors["warning-solid"], onFill: colors["solid-fg"] }),
      danger: Object.freeze({ fill: colors["danger-solid"], onFill: colors["solid-fg"] }),
    }),
  });
}

function parseThemeName(value: string, source: string): ThemeName {
  if (!isThemeName(value)) {
    throw new Error(`Unknown theme "${value}" in ${source}. Expected one of: ${THEME_NAMES.join(", ")}.`);
  }
  return value;
}

/**
 * Picks the theme for the current terminal. Explicit choice wins, then
 * DEFIED_THEME, then the COLORFGBG hint some terminals set ("fg;bg"): background
 * 7 (white) or 15 (bright white) means light, any other ANSI code means dark.
 * Defaults to dark: the common case for developer terminals. Light terminals that
 * set neither variable need --theme light.
 */
export function detectThemeName(env: Readonly<Record<string, string | undefined>>, explicit?: string): ThemeName {
  if (explicit !== undefined) return parseThemeName(explicit, "--theme");
  if (env.DEFIED_THEME !== undefined && env.DEFIED_THEME !== "")
    return parseThemeName(env.DEFIED_THEME, "DEFIED_THEME");

  const bg = env.COLORFGBG?.split(";").at(-1);
  if (bg !== undefined && /^\d+$/.test(bg)) {
    const code = Number(bg);
    return code === 7 || code === 15 ? "light" : "dark";
  }
  return "dark";
}
