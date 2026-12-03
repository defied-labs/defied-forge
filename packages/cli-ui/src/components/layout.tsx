import { Box, Text } from "ink";
import type { ReactNode } from "react";
import type { StatusTone } from "../palette.js";
import { usePalette } from "../provider.js";
import { useOneShot } from "./motion.js";
import { ThemedText } from "./typography.js";

export type BannerProps = Readonly<{
  title: string;
  tagline?: string;
  version?: string;
  /** Types the text in once (live renders only). Off by default, and for screen readers. */
  animate?: boolean;
}>;

/** Characters revealed per tick: the whole banner is typed in about half a second. */
const REVEAL_STEP = 2;

/** Brand header shown once at the top of a command. */
export function Banner({ title, tagline, version, animate = false }: BannerProps) {
  const palette = usePalette();
  const length = Math.max(title.length, tagline?.length ?? 0);
  const tick = useOneShot(Math.ceil(length / REVEAL_STEP), { active: animate });
  const shown = animate ? tick * REVEAL_STEP : length;
  // Padded to the full width, so the box does not grow while the text is typed.
  const reveal = (text: string) => (shown >= text.length ? text : text.slice(0, shown).padEnd(text.length));
  return (
    <Box flexDirection="column" borderStyle="round" borderColor={palette.tones.accent} paddingX={1}>
      <Text>
        <ThemedText tone="accent" bold>
          {"◆ "}
          {reveal(title)}
        </ThemedText>
        {version && shown >= title.length ? <ThemedText tone="muted"> v{version}</ThemedText> : null}
      </Text>
      {tagline ? <ThemedText tone="muted">{reveal(tagline)}</ThemedText> : null}
    </Box>
  );
}

export type StepHeaderProps = Readonly<{ current: number; total: number; title: string; description?: string }>;

/** "2/6 · Database" style header for one wizard step. */
export function StepHeader({ current, total, title, description }: StepHeaderProps) {
  if (!Number.isInteger(current) || !Number.isInteger(total) || current < 1 || current > total) {
    throw new RangeError(`StepHeader: invalid step ${current}/${total}.`);
  }
  return (
    <Box flexDirection="column">
      <Text>
        <ThemedText tone="accent" bold>
          {current}/{total}
        </ThemedText>
        <ThemedText tone="muted"> · </ThemedText>
        <ThemedText tone="text" bold>
          {title}
        </ThemedText>
      </Text>
      {description ? <ThemedText tone="muted">{description}</ThemedText> : null}
    </Box>
  );
}

export type SummaryItem = Readonly<{ label: string; value: string }>;

/** Aligned key → value list, used to recap choices before acting on them. */
export function Summary({ title, items }: Readonly<{ title?: string; items: readonly SummaryItem[] }>) {
  const palette = usePalette();
  const labelWidth = Math.max(0, ...items.map((item) => item.label.length));
  return (
    <Box flexDirection="column" borderStyle="round" borderColor={palette.border} paddingX={1}>
      {title ? (
        <ThemedText tone="text" bold>
          {title}
        </ThemedText>
      ) : null}
      {items.map((item) => (
        <Text key={item.label}>
          <ThemedText tone="muted">{item.label.padEnd(labelWidth)}</ThemedText>
          <ThemedText tone="muted">{"  "}</ThemedText>
          <ThemedText tone="text">{item.value}</ThemedText>
        </Text>
      ))}
    </Box>
  );
}

export type BadgeProps = Readonly<{ tone: StatusTone | "accent"; children: ReactNode }>;

/** Solid label, e.g. a "NEW" or "BETA" marker next to an option. */
export function Badge({ tone, children }: BadgeProps) {
  const { fill, onFill } = usePalette().fills[tone];
  return (
    <Text backgroundColor={fill} color={onFill} bold>
      {" "}
      {children}{" "}
    </Text>
  );
}
