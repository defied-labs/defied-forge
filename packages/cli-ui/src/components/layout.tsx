import { Box, Text } from "ink";
import type { ReactNode } from "react";
import type { StatusTone } from "../palette.js";
import { usePalette } from "../provider.js";
import { ThemedText } from "./typography.js";

export type BannerProps = Readonly<{ title: string; tagline?: string; version?: string }>;

/** Brand header shown once at the top of a command. */
export function Banner({ title, tagline, version }: BannerProps) {
  const palette = usePalette();
  return (
    <Box flexDirection="column" borderStyle="round" borderColor={palette.tones.accent} paddingX={1}>
      <Text>
        <ThemedText tone="accent" bold>
          {"◆ "}
          {title}
        </ThemedText>
        {version ? <ThemedText tone="muted"> v{version}</ThemedText> : null}
      </Text>
      {tagline ? <ThemedText tone="muted">{tagline}</ThemedText> : null}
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
