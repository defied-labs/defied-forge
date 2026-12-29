import type { ProjectConfig } from "@defied-forge/stack-config";

/** Folder of the Next.js app, as a prefix of its paths: "" or "apps/web/". */
export const webPrefix = (config: ProjectConfig) => (config.layout === "turborepo" ? "apps/web/" : "");

/**
 * `.gitignore` / `.dockerignore` lines for folders that a build or a test run writes in each package, or at the root of
 * a monorepo. Anchored: a page at src/app/out or a folder src/lib/dist is the user's own code.
 */
export function outputFolders(config: ProjectConfig, names: readonly string[]): string {
  const roots = config.layout === "turborepo" ? ["/", "/apps/*/", "/packages/*/"] : ["/"];
  return names.flatMap((name) => roots.map((root) => `${root}${name}/`)).join("\n");
}

/** The API runs as its own server in apps/api (Turborepo with Hono or NestJS). */
export const hasApiServer = (config: ProjectConfig) => config.layout === "turborepo" && config.backend !== "next";

export const hasDatabase = (config: ProjectConfig) => config.database !== "none";

export const hasAuth = (config: ProjectConfig) => config.auth !== "none";
