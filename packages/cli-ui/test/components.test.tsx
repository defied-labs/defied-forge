import { renderToString, Text } from "ink";
import { render } from "ink-testing-library";
import { describe, expect, it, vi } from "vitest";
import {
  Badge,
  Banner,
  DefiedProvider,
  KeyHints,
  resolvePalette,
  Select,
  Spinner,
  StatusMessage,
  StepHeader,
  Summary,
  ThemedText,
  TONES,
  usePalette,
} from "../src/index.js";
import { bg, fg, stripAnsi } from "./ansi.js";

const dark = resolvePalette("dark");
const light = resolvePalette("light");

function renderDark(node: React.ReactNode) {
  return render(<DefiedProvider theme="dark">{node}</DefiedProvider>);
}

describe("Banner", () => {
  it("shows title, version and tagline in the accent color", () => {
    const { lastFrame } = renderDark(
      <Banner title="defied" version="0.1.0" tagline="Build production-ready applications in minutes." />,
    );
    const frame = lastFrame() ?? "";
    expect(stripAnsi(frame)).toContain("◆ defied v0.1.0");
    expect(stripAnsi(frame)).toContain("Build production-ready applications in minutes.");
    // The title text itself (not just the border) carries the accent color.
    expect(frame).toContain(`${fg(dark.tones.accent)}◆ defied`);
  });

  it("types the text in when animated, at a fixed width", async () => {
    const { lastFrame, frames } = renderDark(<Banner title="defied" version="0.1.0" tagline="Build apps." animate />);
    const width = (frame: string) => stripAnsi(frame).split("\n")[0]?.length;
    expect(stripAnsi(frames[0] ?? "")).not.toContain("defied");
    await vi.waitFor(() => expect(stripAnsi(lastFrame() ?? "")).toContain("Build apps."));
    expect(stripAnsi(lastFrame() ?? "")).toContain("◆ defied v0.1.0");
    expect(new Set(frames.map(width)).size).toBe(1);
  });
});

describe("StepHeader", () => {
  it("renders progress and title", () => {
    const { lastFrame } = renderDark(
      <StepHeader current={2} total={6} title="Database" description="Where your data lives" />,
    );
    const text = stripAnsi(lastFrame() ?? "");
    expect(text).toContain("2/6 · Database");
    expect(text).toContain("Where your data lives");
  });

  it.each([
    [0, 6],
    [7, 6],
    [1.5, 6],
  ])("rejects an impossible step %s/%s", (current, total) => {
    // Ink's live renderer routes component errors to its ErrorBoundary (exit with error);
    // renderToString rethrows them synchronously, which is what we assert on.
    expect(() =>
      renderToString(
        <DefiedProvider theme="dark">
          <StepHeader current={current} total={total} title="x" />
        </DefiedProvider>,
      ),
    ).toThrow(RangeError);
  });
});

describe("Summary", () => {
  it("aligns values in one column", () => {
    const { lastFrame } = renderDark(
      <Summary
        title="Your project"
        items={[
          { label: "Name", value: "my-app" },
          { label: "Database", value: "Postgres" },
        ]}
      />,
    );
    const lines = stripAnsi(lastFrame() ?? "").split("\n");
    const nameLine = lines.find((line) => line.includes("my-app")) ?? "";
    const dbLine = lines.find((line) => line.includes("Postgres")) ?? "";
    expect(nameLine.indexOf("my-app")).toBe(dbLine.indexOf("Postgres"));
  });
});

describe("theme wiring", () => {
  it.each(TONES)("ThemedText tone=%s renders exactly that palette color", (tone) => {
    const frame = renderDark(<ThemedText tone={tone}>x</ThemedText>).lastFrame() ?? "";
    expect(frame).toContain(`${fg(dark.tones[tone])}x`);
  });

  it("StatusMessage error uses the danger tone for its icon", () => {
    const frame = renderDark(<StatusMessage variant="error">boom</StatusMessage>).lastFrame() ?? "";
    expect(frame).toContain(fg(dark.tones.danger));
    expect(frame).not.toContain(fg(dark.tones.success));
  });

  it("Spinner frame uses the accent tone", () => {
    const frame = renderDark(<Spinner label="Installing" />).lastFrame() ?? "";
    expect(frame).toContain(fg(dark.tones.accent));
  });

  it("ThemedText follows the active theme", () => {
    const darkFrame = renderDark(<ThemedText tone="success">ok</ThemedText>).lastFrame() ?? "";
    const lightFrame =
      render(
        <DefiedProvider theme="light">
          <ThemedText tone="success">ok</ThemedText>
        </DefiedProvider>,
      ).lastFrame() ?? "";
    expect(darkFrame).toContain(fg(dark.tones.success));
    expect(lightFrame).toContain(fg(light.tones.success));
  });

  it("@inkjs/ui Select uses the Prism accent for the focused option", () => {
    const { lastFrame } = renderDark(
      <Select
        options={[
          { label: "Postgres", value: "postgres" },
          { label: "SQLite", value: "sqlite" },
        ]}
      />,
    );
    const lines = (lastFrame() ?? "").split("\n");
    const focused = lines.find((line) => line.includes("Postgres")) ?? "";
    const other = lines.find((line) => line.includes("SQLite")) ?? "";
    // Both the focus indicator and the focused label are accent; the unfocused label is plain text.
    expect(focused).toMatch(
      new RegExp(`${escapeRegExp(fg(dark.tones.accent))}❯.*${escapeRegExp(fg(dark.tones.accent))}.*Postgres`),
    );
    expect(other).toContain(fg(dark.tones.text));
    expect(other).not.toContain(fg(dark.tones.accent));
  });

  it("Badge paints a solid Prism fill", () => {
    const frame = renderDark(<Badge tone="accent">NEW</Badge>).lastFrame() ?? "";
    expect(frame).toContain(bg(dark.fills.accent.fill));
    expect(frame).toContain(fg(dark.fills.accent.onFill));
    expect(stripAnsi(frame)).toContain(" NEW ");
  });

  it("KeyHints lists every shortcut", () => {
    const text = stripAnsi(
      renderDark(
        <KeyHints
          hints={[
            { keys: "↑↓", label: "move" },
            { keys: "enter", label: "select" },
          ]}
        />,
      ).lastFrame() ?? "",
    );
    expect(text).toBe("↑↓ move · enter select");
  });

  it("usePalette fails loudly outside the provider", () => {
    expect(() => renderToString(<Orphan />)).toThrow(/inside <DefiedProvider>/);
  });
});

/** Uses the palette without a DefiedProvider above it. */
function Orphan() {
  usePalette();
  return <Text>never</Text>;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
