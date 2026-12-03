import type { ThemeName } from "@defied/prism-tokens";
import { ThemeProvider } from "@inkjs/ui";
import { createContext, type ReactNode, useContext, useMemo } from "react";
import { type CliPalette, resolvePalette } from "./palette.js";
import { createInkUiTheme } from "./theme.js";

const PaletteContext = createContext<CliPalette | null>(null);

export type DefiedProviderProps = Readonly<{
  theme: ThemeName;
  children: ReactNode;
}>;

/** Root of every defied CLI screen: provides the Prism palette and the themed @inkjs/ui components. */
export function DefiedProvider({ theme, children }: DefiedProviderProps) {
  const palette = useMemo(() => resolvePalette(theme), [theme]);
  const inkUiTheme = useMemo(() => createInkUiTheme(palette), [palette]);

  return (
    <PaletteContext.Provider value={palette}>
      <ThemeProvider theme={inkUiTheme}>{children}</ThemeProvider>
    </PaletteContext.Provider>
  );
}

export function usePalette(): CliPalette {
  const palette = useContext(PaletteContext);
  if (palette === null) {
    throw new Error("usePalette() must be used inside <DefiedProvider>.");
  }
  return palette;
}
