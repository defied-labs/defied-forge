/**
 * The runtime packages tsup inlines into dist/ (tsup.config.ts): the published CLI has no dependencies, so every
 * package manager runs exactly the versions it was tested with. They are devDependencies of apps/cli.
 * test/package.test.ts walks their installed closure for the engines check.
 */
export const BUNDLED = ["@defied/prism-tokens", "@inkjs/ui", "commander", "ink", "react", "zod"] as const;

const escapeRegExp = (name: string) => name.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");

/** Matches a bundled package and its subpaths (react/jsx-runtime), not lookalikes (react-dom). */
export const BUNDLED_PATTERN = new RegExp(`^(?:${BUNDLED.map(escapeRegExp).join("|")})(?:/|$)`);

/**
 * The input files of the last dist/ build, relative to apps/cli (written by tsup.config.ts, never published): the
 * fast tests check that the npm packages in it are exactly BUNDLED's installed closure.
 */
export const BUNDLE_INPUTS = "node_modules/.cache/forge-cli/bundle-inputs.json";
