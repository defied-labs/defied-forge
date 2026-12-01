import type { Module } from "@defied-forge/generator";
import type { ProjectConfig } from "@defied-forge/stack-config";
import { TEMPLATE_FILES } from "../generated/files";

/** Next.js route handlers: the API lives in the app, one route.ts per endpoint (example: /api/health). */
export const backendNext: Module = {
  id: "backend/next",
  when: (config) => config.backend === "next",
  implements: () => ["backend:next"],
  files: { web: TEMPLATE_FILES["backend-next"] },
  slots: { "home-included": '"API: Next.js route handlers (src/app/api)",' },
};

/** Hono mounted inside Next at /api (single layout): one process, one port, one Dockerfile. */
export const backendHono: Module = {
  id: "backend/hono",
  when: (config) => config.backend === "hono" && config.layout === "single",
  implements: () => ["backend:hono"],
  files: { web: TEMPLATE_FILES["backend-hono"] },
  packageJson: { web: { dependencies: ["hono"] } },
  slots: { "home-included": '"API: Hono, mounted at /api (src/app/api)",' },
};

/** API server image (built from the workspace stage) and its compose service, when the Docker addon is on. */
function apiDocker(config: ProjectConfig, entry: string): Record<string, string> {
  if (!config.addons.includes("docker")) return {};
  return {
    "docker-api": `
# apps/api: built in the workspace stage, run as the image's non-root "node" user (docker build --target api .).
FROM build AS api
WORKDIR /app/apps/api
ENV NODE_ENV=production PORT=4000
USER node
EXPOSE 4000
CMD ["node", "${entry}"]`,
    "compose-services": `api:
  build:
    context: .
    target: api
  ports:
    - "4000:4000"`,
  };
}

const apiScripts = (dev: string, build: string, entry: string) => ({ dev, build, start: `node ${entry}`, "check-types": "tsc --noEmit" });

/** Hono as its own Node server in apps/api (Turborepo), next to the Next.js app. */
export const backendHonoServer: Module = {
  id: "backend/hono-server",
  when: (config) => config.backend === "hono" && config.layout === "turborepo",
  implements: () => ["backend:hono"],
  files: { api: TEMPLATE_FILES["backend-hono-server"] },
  packageJson: {
    api: {
      fields: { type: "module", engines: { node: ">=22" } },
      scripts: apiScripts("tsx watch src/index.ts", "tsc", "dist/index.js"),
      dependencies: ["hono", "@hono/node-server"],
      devDependencies: ["typescript", "@types/node", "tsx"],
    },
  },
  slots: (config) => ({ "home-included": '"API: Hono server in apps/api (port 4000)",', ...apiDocker(config, "dist/index.js") }),
};

/** NestJS in apps/api (Turborepo only: it runs as its own app). ESM, decorators compiled by the Nest CLI (tsc). */
export const backendNestjs: Module = {
  id: "backend/nestjs",
  when: (config) => config.backend === "nestjs" && config.layout === "turborepo",
  implements: () => ["backend:nestjs"],
  files: { api: TEMPLATE_FILES["backend-nestjs"] },
  packageJson: {
    api: {
      fields: { type: "module", engines: { node: ">=22" } },
      scripts: apiScripts("nest start --watch", "nest build", "dist/main.js"),
      dependencies: ["@nestjs/common", "@nestjs/core", "@nestjs/platform-express", "reflect-metadata", "rxjs"],
      devDependencies: ["@nestjs/cli", "typescript", "@types/node"],
    },
  },
  slots: (config) => ({ "home-included": '"API: NestJS in apps/api (port 4000)",', ...apiDocker(config, "dist/main.js") }),
};
