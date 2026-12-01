import type { Module } from "@defied-forge/generator";

/** npm: nothing to pin (it ships with Node); install scripts run by default. */
export const pmNpm: Module = {
  id: "pm/npm",
  when: (config) => config.packageManager === "npm",
  implements: () => ["packageManager:npm"],
};

/**
 * bun: installs and runs scripts with Bun while Next and the tools run on Node.
 * Bun blocks install scripts unless trusted; esbuild (used by drizzle-kit) needs its own.
 */
export const pmBun: Module = {
  id: "pm/bun",
  when: (config) => config.packageManager === "bun",
  implements: () => ["packageManager:bun"],
  packageJson: { root: { fields: { trustedDependencies: ["esbuild"] } } },
};
