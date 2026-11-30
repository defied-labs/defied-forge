import { Text, type TextProps } from "ink";
import type { Tone } from "../palette.js";
import { usePalette } from "../provider.js";

export type ThemedTextProps = Readonly<Omit<TextProps, "color"> & { tone?: Tone }>;

/** Ink <Text> whose color is a semantic Prism tone instead of a raw color. */
export function ThemedText({ tone = "text", ...props }: ThemedTextProps) {
  const palette = usePalette();
  return <Text {...props} color={palette.tones[tone]} />;
}

export type KeyHint = Readonly<{ keys: string; label: string }>;

/** Footer line describing the active keyboard shortcuts, e.g. "↑↓ move · enter select". */
export function KeyHints({ hints }: Readonly<{ hints: readonly KeyHint[] }>) {
  return (
    <Text>
      {hints.map((hint, index) => (
        <Text key={hint.keys}>
          {index > 0 ? <ThemedText tone="muted"> · </ThemedText> : null}
          <ThemedText tone="text" bold>
            {hint.keys}
          </ThemedText>
          <ThemedText tone="muted"> {hint.label}</ThemedText>
        </Text>
      ))}
    </Text>
  );
}
