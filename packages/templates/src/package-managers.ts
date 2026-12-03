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

const SETUP_NODE = `- uses: actions/setup-node@v4
  with:
    node-version: 22`;

const json = (parts: string[]) => `[${parts.map((part) => JSON.stringify(part)).join(", ")}]`;

export const PACKAGE_MANAGERS: Readonly<Record<PackageManager, PackageManagerProfile>> = {
  pnpm: {
    lockfile: "pnpm-lock.yaml",
    installCommand: ifLockfile("pnpm-lock.yaml", "pnpm install --frozen-lockfile", "pnpm install --no-frozen-lockfile"),
    run: "pnpm",
    dockerSetup: "RUN corepack enable",
    ciSetup: `# Reads the pnpm version from package.json "packageManager".
- uses: pnpm/action-setup@v4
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
    dockerSetup: "",
    ciSetup: SETUP_NODE,
    composeRun: (script, ...args) => json(["npm", "run", script, ...(args.length > 0 ? ["--", ...args] : [])]),
    shellRun: (script, ...args) => ["npm", "run", script, ...(args.length > 0 ? ["--", ...args] : [])].join(" "),
  },
  bun: {
    lockfile: "bun.lock",
    installCommand: ifLockfile("bun.lock", "bun install --frozen-lockfile", "bun install"),
    run: "bun run",
    // Bun installs and runs scripts; Next itself still runs on Node, which the image already has.
    dockerSetup: `RUN npm install --global bun@${BUN_VERSION}`,
    ciSetup: `${SETUP_NODE}
- uses: oven-sh/setup-bun@v2
  with:
    bun-version: ${BUN_VERSION}`,
    composeRun: (script, ...args) => json(["bun", "run", script, ...args]),
    shellRun: (script, ...args) => ["bun", "run", script, ...args].join(" "),
  },
};
