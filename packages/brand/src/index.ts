import {
  buildThemeCss,
  resolveTheme,
  type ThemeColors,
  type ThemeCssResult,
  type ThemeName,
  type ThemeOverrides,
} from "@defied/prism-tokens";

/**
 * Defied brand mint, sampled from the Defied Prism website. The published
 * @defied/prism-tokens (0.2.0) still ships violet defaults, so the brand lives
 * here as an override until upstream catches up.
 */
export const BRAND_PRIMARY = "#5ad1a1";

/**
 * The only hand-picked colors. Prism derives everything else (hover/active
 * shades, readable text on primary, AA-safe ring and link per theme).
 * Dark surfaces match the Prism site (#1a1a1a page, #2b2b2b raised); `muted`
 * is #242424 because #2b2b2b drops status colors below 3:1 on it.
 */
export const BRAND_OVERRIDES: Readonly<Record<ThemeName, Readonly<ThemeOverrides>>> = Object.freeze({
  light: Object.freeze({ primary: BRAND_PRIMARY }),
  dark: Object.freeze({
    primary: BRAND_PRIMARY,
    bg: "#1a1a1a",
    "bg-subtle": "#202020",
    muted: "#242424",
    "muted-fg": "#afafaf",
    border: "#2b2b2b",
    secondary: "#2b2b2b",
    "secondary-hover": "#333333",
    "secondary-active": "#3a3a3a",
    "ghost-hover": "#2b2b2b",
    "ghost-active": "#333333",
    "neutral-bg": "#242424",
  }),
});

/** Full resolved color set for one theme: Prism defaults + brand overrides. */
export function brandTheme(theme: ThemeName): ThemeColors {
  return resolveTheme(theme, { ...BRAND_OVERRIDES[theme] });
}

/** CSS re-theming Prism with the brand. Import after @defied/prism-tokens/tokens.css. */
export function brandThemeCss(): ThemeCssResult {
  return buildThemeCss({ light: { ...BRAND_OVERRIDES.light }, dark: { ...BRAND_OVERRIDES.dark } });
}
