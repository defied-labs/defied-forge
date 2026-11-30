declare const __DEFIED_VERSION__: string | undefined;

/** Injected by tsup from package.json; "dev" when running unbundled (tests, tsc). */
export const VERSION: string = typeof __DEFIED_VERSION__ === "string" ? __DEFIED_VERSION__ : "dev";
export const TAGLINE = "Build production-ready applications in minutes.";
