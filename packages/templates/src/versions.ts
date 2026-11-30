/**
 * Every dependency a generated project can contain, pinned exactly. Modules list
 * names only; the generator takes versions from here, so no two modules can disagree.
 *
 * Next/React/Tailwind/TypeScript match what apps/web runs in this monorepo.
 * Bumps go through the nightly matrix before they merge.
 */
export const VERSIONS = {
  next: "16.4.6",
  react: "19.3.1",
  "react-dom": "19.3.1",
  typescript: "5.9.3",
  "@types/node": "22.20.7",
  "@types/react": "19.3.3",
  "@types/react-dom": "19.3.0",
  tailwindcss: "4.3.5",
  "@tailwindcss/postcss": "4.3.5",
  "@defied/prism-core": "0.2.1",
  "@defied/prism-react": "0.2.0",
  "@defied/prism-tokens": "0.2.0",
  "@biomejs/biome": "2.6.9",
  "better-auth": "1.7.29",
  "drizzle-orm": "0.45.4",
  "drizzle-kit": "0.31.11",
  pg: "8.23.1",
  "@types/pg": "8.23.1",
  vitest: "5.1.2",
} as const satisfies Record<string, string>;

export type Dependency = keyof typeof VERSIONS;

/** The pnpm generated projects pin in "packageManager" (Corepack, CI and the Dockerfile read it). */
export const PNPM_VERSION = "10.34.9";

/** Prism CLI that produced the committed component snapshot in templates/base (see scripts/sync-prism.mts). */
export const PRISM_CLI_VERSION = "0.2.1";

/** Components shipped in base: what the landing page and (M2) auth pages need. */
export const PRISM_COMPONENTS = ["button", "input", "field", "card", "toast"] as const;
