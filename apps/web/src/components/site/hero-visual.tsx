"use client";

import { BRAND_PRIMARY } from "@defied-forge/brand";
import { DEFAULTS, RUN_DEFAULTS, summarize, summarizeRun } from "@defied-forge/stack-config";
import { useTheme } from "next-themes";
import dynamic from "next/dynamic";
import { useRef } from "react";

// WebGL is browser-only and heavy: never on the server, loaded after the page is interactive.
const LaserFlow = dynamic(
  () =>
    import("@/components/reactbits/laser-flow").then(
      (module) => module.LaserFlow,
    ),
  {
    ssr: false,
  },
);

/** The real recap `forge create my-app --yes` prints, not invented copy. */
const RECAP = [
  ...summarize({
    name: "my-app",
    ...DEFAULTS,
    addons: [...DEFAULTS.addons],
  }),
  ...summarizeRun(RUN_DEFAULTS),
];
const LABEL_WIDTH = Math.max(...RECAP.map((item) => item.label.length));

/**
 * Hero: a mint laser (React Bits LaserFlow) pouring onto a terminal panel that
 * shows the CLI's output. LaserFlow freezes under prefers-reduced-motion and
 * pauses off-screen; without WebGL2 only the CSS glow behind it remains.
 */
export type HeroVisualProps = Readonly<{
  className?: string;
  /** From the real generator (computed on the server by the page): files `forge create my-app --yes` writes. */
  fileCount: number;
  /** Labels of the default options not generated yet, as the CLI lists them. */
  pending: readonly string[];
}>;

export function HeroVisual({ className = "", fileCount, pending }: HeroVisualProps) {
  const surfaceRef = useRef<HTMLDivElement>(null);
  const { resolvedTheme } = useTheme();

  return (
    <div className={`relative h-[480px] w-full sm:h-[580px] ${className}`}>
      <div
        aria-hidden="true"
        className="absolute inset-x-[15%] bottom-[18%] h-1/2 rounded-full bg-[radial-gradient(closest-side,rgb(90_209_161/0.28),transparent)] blur-2xl"
      />
      <LaserFlow
        aria-hidden="true"
        // Fade the canvas out at the top and sides: LaserFlow's fog fills its box and would show hard edges.
        className="absolute! inset-0 [mask-composite:intersect] [mask-image:linear-gradient(to_bottom,transparent,black_40%),linear-gradient(to_right,transparent,black_25%,black_75%,transparent)]"
        surfaceRef={surfaceRef}
        color={BRAND_PRIMARY}
        beamPosition={0.5}
        surfaceLevel={0.85}
        intensity={1.4}
        theme={resolvedTheme === "light" ? "light" : "dark"}
      />
      <div
        ref={surfaceRef}
        className="absolute inset-x-0 bottom-0 overflow-hidden rounded-prism-xl border border-prism-border bg-prism-bg-subtle/90 shadow-prism-lg backdrop-blur-sm"
      >
        <div
          className="flex items-center gap-1.5 border-b border-prism-border px-4 py-2.5"
          aria-hidden="true"
        >
          <span className="size-2.5 rounded-full bg-prism-border-strong/60" />
          <span className="size-2.5 rounded-full bg-prism-border-strong/60" />
          <span className="size-2.5 rounded-full bg-prism-border-strong/60" />
        </div>
        <figure className="px-4 py-4">
          <figcaption className="sr-only">
            Output of forge create my-app --yes
          </figcaption>
          {/* Recap rows fit from 390px up; pre-wrap lets the long final notice wrap instead of overflowing. */}
          <pre className="font-prism-mono text-[10px] leading-relaxed whitespace-pre-wrap text-prism-fg min-[420px]:text-prism-xs">
            <span className="text-prism-muted-fg">$ </span>
            forge create my-app --yes
            {"\n\n"}
            {RECAP.map((item) => (
              <span key={item.label}>
                <span className="text-prism-muted-fg">
                  {item.label.padEnd(LABEL_WIDTH)}
                </span>
                {"  "}
                {item.value}
                {"\n"}
              </span>
            ))}
            {"\n"}
            <span className="text-prism-link">✔</span> Created my-app/ ({fileCount} files)
            {"\n"}
            {pending.length > 0 ? (
              <>
                <span className="text-prism-warning-fg">⚠</span> Not generated yet (coming in a later Forge release,
                recorded in forge.json): {pending.join(", ")}.{"\n"}
              </>
            ) : null}
            <span className="text-prism-link">✔</span> Initialized a git
            repository with &quot;Initial commit from Defied Forge&quot;.
          </pre>
        </figure>
      </div>
    </div>
  );
}
