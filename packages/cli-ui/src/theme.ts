import { defaultTheme, extendTheme, type Theme } from "@inkjs/ui";
import type { CliPalette, StatusTone } from "./palette.js";

type Variant = "success" | "error" | "warning" | "info";

const toneByVariant: Readonly<Record<Variant, StatusTone>> = {
  success: "success",
  error: "danger",
  warning: "warning",
  info: "info",
};

function optionLabel(palette: CliPalette) {
  return ({ isFocused, isSelected }: { isFocused: boolean; isSelected: boolean }) => {
    if (isFocused) return { color: palette.tones.accent, bold: true };
    if (isSelected) return { color: palette.tones.success };
    return { color: palette.tones.text };
  };
}

function listTheme(palette: CliPalette) {
  return {
    styles: {
      selectedIndicator: () => ({ color: palette.tones.success }),
      focusIndicator: () => ({ color: palette.tones.accent }),
      label: optionLabel(palette),
      highlightedText: () => ({ bold: true, underline: true }),
    },
  };
}

/** @inkjs/ui theme whose every color comes from the Prism-derived palette. */
export function createInkUiTheme(palette: CliPalette): Theme {
  const variantColor = ({ variant }: { variant: Variant }) => palette.tones[toneByVariant[variant]];

  return extendTheme(defaultTheme, {
    components: {
      Select: listTheme(palette),
      MultiSelect: listTheme(palette),
      Spinner: { styles: { frame: () => ({ color: palette.tones.accent }) } },
      StatusMessage: {
        styles: { icon: (props: { variant: Variant }) => ({ color: variantColor(props) }) },
      },
      Alert: {
        styles: {
          container: (props: { variant: Variant }) => ({
            flexGrow: 1,
            borderStyle: "round",
            borderColor: variantColor(props),
            gap: 1,
            paddingX: 1,
          }),
          icon: (props: { variant: Variant }) => ({ color: variantColor(props) }),
        },
      },
      ConfirmInput: {
        styles: {
          input: ({ isFocused }: { isFocused: boolean }) => ({ color: palette.tones.accent, dimColor: !isFocused }),
        },
      },
      TextInput: { styles: { value: () => ({ color: palette.tones.text }) } },
      ProgressBar: {
        styles: {
          completed: () => ({ color: palette.tones.accent }),
          remaining: () => ({ color: palette.tones.muted }),
        },
      },
    },
  });
}
