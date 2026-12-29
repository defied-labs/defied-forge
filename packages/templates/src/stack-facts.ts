import type { ProjectConfig } from "@defied-forge/stack-config";

/** Folder of the Next.js app, as a prefix of its paths: "" or "apps/web/". */
export const webPrefix = (config: ProjectConfig) => (config.layout === "turborepo" ? "apps/web/" : "");

/** The API runs as its own server in apps/api (Turborepo with Hono or NestJS). */
export const hasApiServer = (config: ProjectConfig) => config.layout === "turborepo" && config.backend !== "next";

export const hasDatabase = (config: ProjectConfig) => config.database !== "none";

export const hasAuth = (config: ProjectConfig) => config.auth !== "none";
