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
  "@defied/prism-core": "0.5.1",
  "@defied/prism-react": "0.4.1",
  "@defied/prism-tokens": "0.4.1",
  // shadcn/ui: what the pinned shadcn CLI adds (see scripts/sync-shadcn.mts). `shadcn` itself is a dev dependency:
  // its tailwind.css is imported by globals.css, and it keeps `npx shadcn add` on the same version.
  shadcn: "4.24.0",
  "class-variance-authority": "0.7.1",
  cn: "0.5.2",
  "lucide-react": "1.87.0",
  "next-themes": "0.4.6",
  "radix-ui": "1.8.1",
  sonner: "2.0.8",
  "tw-animate-css": "1.4.0",
  "@biomejs/biome": "2.6.9",
  "better-auth": "1.7.29",
  // Same version as better-auth: src/lib/auth-env.ts validates TRUSTED_PROXIES with its parser (a test checks they match).
  "@better-auth/core": "1.7.29",
  "drizzle-orm": "0.45.4",
  "drizzle-kit": "0.31.11",
  pg: "8.23.1",
  "@libsql/client": "0.18.0",
  hono: "4.13.23",
  turbo: "2.11.13",
  tsup: "9.0.0",
  "@hono/node-server": "2.1.11",
  tsx: "4.23.15",
  "@nestjs/common": "12.6.3",
  "@nestjs/core": "12.6.3",
  "@nestjs/platform-express": "12.6.3",
  "@nestjs/cli": "12.0.15",
  "reflect-metadata": "0.2.2",
  rxjs: "7.8.2",
  "@types/pg": "8.23.1",
  vitest: "5.1.2",
  // Vitest 5's required peer: listed explicitly so npm (which may skip it) and every lockfile agree.
  vite: "8.4.0",
  // ESLint 10 is out, but eslint-config-next's plugins (react, import, jsx-a11y) only support 9.
  eslint: "9.39.5",
  "eslint-config-next": "16.4.6",
  // includeIgnoreFile with gitignoreResolution (ESLint 9 doesn't re-export it from eslint/config; 10 does).
  "@eslint/config-helpers": "0.7.0",
  "eslint-config-prettier": "10.1.9",
  prettier: "3.10.1",
  "typescript-eslint": "8.74.0",
} as const satisfies Record<string, string>;

export type Dependency = keyof typeof VERSIONS;

/** The pnpm generated projects pin in "packageManager" (Corepack, CI and the Dockerfile read it). */
export const PNPM_VERSION = "10.34.9";

/**
 * npm that installs npm projects in CI and Docker. Node 22 ships npm 10, which rejects lockfiles written by
 * npm 11; npm 11 accepts both. Runs through npx, so nobody's global npm changes.
 */
export const NPM_VERSION = "11.13.0";

/** Bun used by CI (oven-sh/setup-bun) and the Dockerfile for bun projects: the version the build tests run locally. */
export const BUN_VERSION = "1.3.14";

/** Prism CLI that produced the committed component snapshot in templates/ui-prism (see scripts/sync-prism.mts). */
export const PRISM_CLI_VERSION = "0.5.1";

/** Components shipped with --ui prism: what the landing page and (M2) auth pages need. */
export const PRISM_COMPONENTS = ["button", "input", "field", "card", "toast"] as const;

/** shadcn CLI that produced the committed snapshot in templates/ui-shadcn (see scripts/sync-shadcn.mts). */
export const SHADCN_CLI_VERSION = VERSIONS.shadcn;

/** Components shipped with --ui shadcn: the shadcn counterparts of PRISM_COMPONENTS (sonner is the toast). */
export const SHADCN_COMPONENTS = ["button", "card", "input", "label", "sonner"] as const;
