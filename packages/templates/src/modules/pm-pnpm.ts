import type { Module } from "@defied-forge/generator";
import { PNPM_VERSION } from "../versions";

/**
 * pnpm: pins the pnpm version (Corepack, pnpm/action-setup in CI and the Dockerfile all read
 * "packageManager"), so every machine installs with the same pnpm.
 */
export const pmPnpm: Module = {
  id: "pm/pnpm",
  when: (config) => config.packageManager === "pnpm",
  implements: () => ["packageManager:pnpm"],
  packageJson: {
    root: {
      fields: {
        packageManager: `pnpm@${PNPM_VERSION}`,
        // pnpm 10 blocks install scripts by default. esbuild (used by drizzle-kit) needs its own;
        // listing it is a no-op when it isn't installed.
        pnpm: { onlyBuiltDependencies: ["esbuild"] },
      },
    },
  },
};
