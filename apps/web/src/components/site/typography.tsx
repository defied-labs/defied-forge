import type { ReactNode } from "react";

type Level = "h1" | "h2" | "h3";

const sizeByLevel: Readonly<Record<Level, string>> = {
  h1: "text-4xl sm:text-5xl lg:text-6xl",
  h2: "text-3xl sm:text-4xl",
  h3: "text-2xl",
};

/** Serif headline in the Defied voice. Wrap words in <Accent> for the brand color. */
export function Display({
  as: Tag = "h2",
  className = "",
  children,
}: Readonly<{ as?: Level; className?: string; children: ReactNode }>) {
  return (
    <Tag
      className={`font-display font-normal tracking-tight text-prism-fg text-balance ${sizeByLevel[Tag]} ${className}`}
    >
      {children}
    </Tag>
  );
}

/**
 * Brand-colored words inside a Display. Uses the `link` token, not `primary`:
 * Prism nudges it to AA on each theme's background (mint on dark, deep mint on white).
 */
export function Accent({
  italic = false,
  children,
}: Readonly<{ italic?: boolean; children: ReactNode }>) {
  return (
    <span className={`text-prism-link ${italic ? "italic" : ""}`}>
      {children}
    </span>
  );
}

/** Small uppercase label above a section title. */
export function Eyebrow({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <p className="font-prism-mono text-prism-xs uppercase tracking-[0.18em] text-prism-link">
      {children}
    </p>
  );
}

/** Body copy one step larger than default, muted. */
export function Lead({
  className = "",
  children,
}: Readonly<{ className?: string; children: ReactNode }>) {
  return (
    <p
      className={`text-prism-lg leading-prism-normal text-prism-muted-fg text-pretty ${className}`}
    >
      {children}
    </p>
  );
}
