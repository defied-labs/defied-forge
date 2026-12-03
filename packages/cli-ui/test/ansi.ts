/** ANSI truecolor foreground sequence chalk emits for a hex color. */
export function fg(hex: string): string {
  return `\u001b[38;2;${rgb(hex).join(";")}m`;
}

/** ANSI truecolor background sequence chalk emits for a hex color. */
export function bg(hex: string): string {
  return `\u001b[48;2;${rgb(hex).join(";")}m`;
}

export function stripAnsi(text: string): string {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: matching ANSI escapes is the point
  return text.replace(/\u001b\[[0-9;]*m/g, "");
}

function rgb(hex: string): [number, number, number] {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!match) throw new Error(`Not a #rrggbb color: ${hex}`);
  return [
    Number.parseInt(match[1] ?? "", 16),
    Number.parseInt(match[2] ?? "", 16),
    Number.parseInt(match[3] ?? "", 16),
  ];
}
