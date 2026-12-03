import { Box, Text, useAnimation, useIsScreenReaderEnabled } from "ink";
import { useEffect, useRef, useState } from "react";
import { ThemedText } from "./typography.js";

/**
 * Counts ticks from 0 to `ticks` once, starting when `active` turns true, then calls `onDone` (once).
 * Screen readers get the last tick right away: nothing moves for them.
 */
export function useOneShot(
  ticks: number,
  { active = true, interval = 20, onDone }: Readonly<{ active?: boolean; interval?: number; onDone?: () => void }> = {},
): number {
  const screenReader = useIsScreenReaderEnabled();
  const [done, setDone] = useState(false);
  const { frame } = useAnimation({ interval, isActive: active && !done && !screenReader });
  const tick = !active ? 0 : done || screenReader ? ticks : Math.min(frame, ticks);
  // Latest callback without re-running the effect: a re-render after the end must not fire it twice.
  const end = useRef(onDone);
  end.current = onDone;
  useEffect(() => {
    if (!active || tick < ticks) return;
    setDone(true);
    end.current?.();
  }, [active, tick, ticks]);
  return tick;
}

export type Pick = Readonly<{ label: string; value: string }>;

/** The answers given so far. Each new one is typed in, highlighted, at the end of the list. */
export function PickList({ items }: Readonly<{ items: readonly Pick[] }>) {
  if (items.length === 0) return null;
  return (
    <Box flexDirection="column">
      {items.map((item) => (
        <PickLine key={item.label} {...item} />
      ))}
    </Box>
  );
}

function PickLine({ label, value }: Pick) {
  const shown = useOneShot(Math.ceil(value.length / 2)) * 2;
  const typing = shown < value.length;
  return (
    <Text>
      <ThemedText tone={typing ? "accent" : "success"}>{typing ? "+ " : "✔ "}</ThemedText>
      <ThemedText tone="muted">{label} </ThemedText>
      <ThemedText tone={typing ? "accent" : "text"} bold={typing}>
        {value.slice(0, shown)}
      </ThemedText>
    </Text>
  );
}

const PARCEL_WIDTH = 7;
/** How far the parcel travels (columns) and how fast (columns per tick). */
const SHIP_DISTANCE = 48;
const SHIP_SPEED = 3;

export type ParcelProps = Readonly<{
  /** What is in the box. */
  label: string;
  /** Turns true to send it: the parcel leaves to the right, then `onShipped` is called. */
  shipping?: boolean;
  onShipped?: () => void;
}>;

/** A gift-wrapped box: wrapped when it appears, shipped away on demand. */
export function Parcel({ label, shipping = false, onShipped }: ParcelProps) {
  const wrapped = useOneShot(3, { interval: 70 }) >= 3;
  const offset =
    useOneShot(Math.ceil(SHIP_DISTANCE / SHIP_SPEED), { active: shipping, interval: 30, onDone: onShipped }) *
    SHIP_SPEED;
  const pad = " ".repeat(offset);
  // Speed lines behind the two middle rows while it travels.
  const trail = "╌".repeat(Math.min(offset, 6)).padStart(offset);
  const rows = [
    `${pad}${wrapped ? "   ∞" : ""}`,
    `${pad}${wrapped ? "┏━━╋━━┓" : "┏     ┓"}`,
    `${trail}${wrapped ? "┃  ┃  ┃" : "┃     ┃"}`,
    `${trail}┗━━${wrapped ? "┻" : "━"}━━┛`,
  ];
  return (
    <Box flexDirection="column">
      {rows.map((row, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: fixed rows of one drawing
        <Text key={index}>
          <ThemedText tone={index === 0 ? "warning" : "accent"} bold>
            {row.padEnd(offset + PARCEL_WIDTH)}
          </ThemedText>
          {index === 2 && offset === 0 ? (
            <ThemedText tone="muted">
              {"  "}
              {wrapped ? `${label} is gift-wrapped · enter ships it` : `Wrapping ${label}…`}
            </ThemedText>
          ) : null}
        </Text>
      ))}
    </Box>
  );
}

const GRAPH = ["●━━●━━━━━━━●━━◉", "   ┗━━●━━━┛"] as const;
const GRAPH_WIDTH = GRAPH[0].length;
/** Ticks the finished graph stays on screen before `onDone`. */
const GRAPH_HOLD = 8;

/** A commit graph drawn left to right (a branch that merges back into `branch`), then `onDone`. */
export function GitGraph({ branch, onDone }: Readonly<{ branch: string; onDone?: () => void }>) {
  const shown = useOneShot(GRAPH_WIDTH + GRAPH_HOLD, { interval: 35, onDone });
  const drawn = shown >= GRAPH_WIDTH;
  return (
    <Box flexDirection="column">
      <Text>
        <ThemedText tone="accent" bold>
          {GRAPH[0].slice(0, shown)}
        </ThemedText>
        {drawn ? <ThemedText tone="text"> {branch}</ThemedText> : null}
      </Text>
      <Text>
        <ThemedText tone="info">{GRAPH[1].slice(0, shown)}</ThemedText>
        {drawn ? <ThemedText tone="muted">{"     first commit ready"}</ThemedText> : null}
      </Text>
    </Box>
  );
}
