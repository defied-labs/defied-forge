import type { PackageManager } from "@defied-forge/stack-config";
import { BUN_VERSION, NPM_VERSION } from "./versions";

/**
 * Everything that differs between package managers, in one place: the Dockerfile, the CI
 * workflow, compose's migrate step, README text and the CLI's next steps all read this.
 */
export type PackageManagerProfile = Readonly<{
  lockfile: string;
  /** Installs from the lockfile when it's committed, resolves fresh otherwise (the first commit has none without --install). */
  installCommand: string;
  /** Prefix that runs a package.json script: `${run} build`. */
  run: string;
  /** Plain install, as a person types it (AGENTS.md); CI and Docker use installCommand. */
  install: string;
  /** Runs a binary of an installed dependency: `${exec} shadcn add button`. */
  exec: string;
  /** Downloads and runs a package that isn't a dependency: `${dlx} @defied/prism-cli add button`. */
  dlx: string;
  /** Dockerfile lines that make the package manager available in the node:22-alpine base stage. */
  dockerSetup: string;
  /** GitHub Actions steps after checkout that install Node (and the package manager). */
  ciSetup: string;
  /** Exec form for compose `command:`, running a script with extra arguments. */
  composeRun: (script: string, ...args: string[]) => string;
  /** Shell form of the same: `npm run db:push -- --force`. */
  shellRun: (script: string, ...args: string[]) => string;
}>;

const ifLockfile = (lockfile: string, frozen: string, fresh: string) =>
  `if [ -f ${lockfile} ]; then ${frozen}; else ${fresh}; fi`;

// Same commits as this repository's workflows: Dependabot bumps those, and test/templates.test.ts then fails until these
// pins (and templates/addon-github-actions) are updated to match.
const SETUP_NODE = `- uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0
  with:
    node-version: 22
    # setup-node >= 5 caches npm by itself when package.json names it in "packageManager" (Turborepo always does),
    # and fails without a lockfile: projects created without --install have none until the first install.
    package-manager-cache: false`;

const json = (parts: string[]) => `[${parts.map((part) => JSON.stringify(part)).join(", ")}]`;

export const PACKAGE_MANAGERS: Readonly<Record<PackageManager, PackageManagerProfile>> = {
  pnpm: {
    lockfile: "pnpm-lock.yaml",
    installCommand: ifLockfile("pnpm-lock.yaml", "pnpm install --frozen-lockfile", "pnpm install --no-frozen-lockfile"),
    run: "pnpm",
    install: "pnpm install",
    exec: "pnpm exec",
    dlx: "pnpm dlx",
    dockerSetup: "RUN corepack enable",
    ciSetup: `# Reads the pnpm version from package.json "packageManager".
- uses: pnpm/action-setup@73e46992e05b19abd31f2f3c20e0e7370d762115 # v6.1.1
${SETUP_NODE}`,
    composeRun: (script, ...args) => json(["pnpm", script, ...args]),
    shellRun: (script, ...args) => ["pnpm", script, ...args].join(" "),
  },
  npm: {
    lockfile: "package-lock.json",
    // npm 11 reads lockfiles written by npm 10 and 11 alike (Node 22's own npm 10 rejects npm 11's).
    installCommand: ifLockfile(
      "package-lock.json",
      `npx --yes npm@${NPM_VERSION} ci`,
      `npx --yes npm@${NPM_VERSION} install`,
    ),
    run: "npm run",
    install: "npm install",
    exec: "npx",
    dlx: "npx",
    dockerSetup: "",
    ciSetup: SETUP_NODE,
    composeRun: (script, ...args) => json(["npm", "run", script, ...(args.length > 0 ? ["--", ...args] : [])]),
    shellRun: (script, ...args) => ["npm", "run", script, ...(args.length > 0 ? ["--", ...args] : [])].join(" "),
  },
  bun: {
    lockfile: "bun.lock",
    installCommand: ifLockfile("bun.lock", "bun install --frozen-lockfile", "bun install"),
    run: "bun run",
    install: "bun install",
    exec: "bunx",
    dlx: "bunx",
    // Bun installs and runs scripts; Next itself still runs on Node, which the image already has.
    dockerSetup: `RUN npm install --global bun@${BUN_VERSION}`,
    ciSetup: `${SETUP_NODE}
- uses: oven-sh/setup-bun@0c5077e51419868618aeaa5fe8019c62421857d6 # v2.2.0
  with:
    bun-version: ${BUN_VERSION}
    # Otherwise it caches its own binary and runs it on later runs: an install script could overwrite it once.
    no-cache: true`,
    composeRun: (script, ...args) => json(["bun", "run", script, ...args]),
    shellRun: (script, ...args) => ["bun", "run", script, ...args].join(" "),
  },
};
