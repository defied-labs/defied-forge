import type { Files, Module, PackageFragment, PerWorkspace } from "@defied-forge/generator";
import type { ProjectConfig } from "@defied-forge/stack-config";
import { TEMPLATE_FILES } from "../generated/files";
import { UI_LAYERS } from "../ui";
import { NODE_ENGINES } from "./base";
import { composeDatabase } from "./db-compose";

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

const API_URL = "http://localhost:4000";

const indent = (text: string, spaces: number) =>
  text
    .split("\n")
    .map((line) => (line === "" ? line : " ".repeat(spaces) + line))
    .join("\n");

/** The API server's image and compose service, reaching the same database as the web app. */
function apiDocker(config: ProjectConfig, entry: string): Record<string, string> {
  if (!config.addons.includes("docker")) return {};
  const database = composeDatabase(config);
  return {
    "docker-api": `
# apps/api: built in the workspace stage, run as uid 1001 like the web app (they share the SQLite volume).
# docker build --target api .
FROM build AS api
WORKDIR /app/apps/api
ENV NODE_ENV=production
USER 1001:1001
EXPOSE 4000
CMD ["node", "${entry}"]`,
    "compose-services": [
      `api:
  build:
    context: .
    target: api
  ports:
    - "127.0.0.1:4000:4000"
  env_file:
    - path: .env
      required: false
  logging: *logging
  environment:
    NODE_ENV: production
    # Over .env's API_PORT: the published port and API_URL below say 4000.
    API_PORT: "4000"`,
      ...(database ? [indent(database.environment, 4), indent(database.rest, 2)] : []),
    ].join("\n"),
    // The web app calls the API by its service name inside the stack.
    "compose-app-env": "API_URL: http://api:4000",
  };
}

/** Files every API server shares: the root .env loader, a health check (with the database when there is one), and the web app's client. */
function apiFiles(config: ProjectConfig, server: Files): PerWorkspace<Files> {
  const health = config.database === "none" ? TEMPLATE_FILES["api-health-plain"] : TEMPLATE_FILES["api-health-db"];
  return {
    api: { ...server, ...TEMPLATE_FILES["api-env"], ...health },
    // The client's test ships only with Vitest, which runs it.
    web: {
      ...Object.fromEntries(
        Object.entries(TEMPLATE_FILES["web-api-client"]).filter(
          ([path]) => !path.endsWith(".test.ts") || config.addons.includes("vitest"),
        ),
      ),
      ...UI_LAYERS[config.ui].api,
    },
  };
}

function apiPackage(
  config: ProjectConfig,
  fragment: Required<Pick<PackageFragment, "scripts" | "dependencies" | "devDependencies">>,
): PerWorkspace<PackageFragment> {
  return {
    api: {
      fields: { type: "module", engines: { node: NODE_ENGINES } },
      scripts: fragment.scripts,
      dependencies: [...fragment.dependencies, ...(config.database === "none" ? [] : ["@repo/db"])],
      devDependencies: fragment.devDependencies,
    },
  };
}

const apiScripts = (dev: string, build: string, entry: string) => ({
  dev,
  build,
  start: `node ${entry}`,
  "check-types": "tsc --noEmit",
});

/** The web app's view of the API: its URL in .env, and its status on the home page. */
function apiSlots(config: ProjectConfig, label: string, entry: string): Record<string, string> {
  return {
    "home-included": `"API: ${label} in apps/api",`,
    "home-imports": 'import { ApiStatus } from "@/components/api-status";',
    "home-actions": "<ApiStatus />",
    ...apiDocker(config, entry),
  };
}

const API_ENV = [
  { key: "API_URL", example: API_URL, description: "Where the web app reaches the API server (apps/api)." },
  {
    key: "API_PORT",
    example: "4000",
    description: "The port the API server (apps/api) listens on; change API_URL with it.",
  },
];

/** Hono as its own Node server in apps/api (Turborepo), next to the Next.js app. */
export const backendHonoServer: Module = {
  id: "backend/hono-server",
  when: (config) => config.backend === "hono" && config.layout === "turborepo",
  implements: () => ["backend:hono"],
  files: (config) => apiFiles(config, TEMPLATE_FILES["backend-hono-server"]),
  packageJson: (config) =>
    apiPackage(config, {
      scripts: apiScripts("tsx watch src/index.ts", "tsc", "dist/index.js"),
      dependencies: ["hono", "@hono/node-server"],
      devDependencies: ["typescript", "@types/node", "tsx"],
    }),
  env: API_ENV,
  slots: (config) => apiSlots(config, "Hono server", "dist/index.js"),
};

/** NestJS in apps/api (Turborepo only: it runs as its own app). ESM, decorators compiled by the Nest CLI (tsc). */
export const backendNestjs: Module = {
  id: "backend/nestjs",
  when: (config) => config.backend === "nestjs" && config.layout === "turborepo",
  implements: () => ["backend:nestjs"],
  files: (config) => apiFiles(config, TEMPLATE_FILES["backend-nestjs"]),
  packageJson: (config) =>
    apiPackage(config, {
      scripts: apiScripts("nest start --watch", "nest build", "dist/main.js"),
      dependencies: ["@nestjs/common", "@nestjs/core", "@nestjs/platform-express", "reflect-metadata", "rxjs"],
      devDependencies: ["@nestjs/cli", "typescript", "@types/node"],
    }),
  env: API_ENV,
  slots: (config) => apiSlots(config, "NestJS", "dist/main.js"),
};
