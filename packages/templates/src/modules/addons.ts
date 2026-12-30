import type { Module } from "@defied-forge/generator";
import type { ProjectConfig } from "@defied-forge/stack-config";
import { agentsSlots } from "../agent-rules";
import { TEMPLATE_FILES } from "../generated/files";
import { PACKAGE_MANAGERS } from "../package-managers";
import { README_AGENTS, readmeCi, readmeDocker, readmeTests } from "../readme";
import { outputFolders } from "../stack-facts";

const STANDALONE = '// Self-contained server in .next/standalone, used by the Dockerfile.\noutput: "standalone",';

/** Docker slot fills: the single app installs from its manifest; the monorepo copies the whole workspace first. */
function dockerSlots(config: ProjectConfig): Record<string, string> {
  const pm = PACKAGE_MANAGERS[config.packageManager];
  const monorepo = config.layout === "turborepo";
  return {
    "home-included": '"Dockerfile and compose.yaml",',
    "readme-sections": readmeDocker(config),
    "dockerignore-output": outputFolders(config, ["dist"]),
    ...(pm.dockerSetup ? { "docker-setup": pm.dockerSetup } : {}),
    "docker-install": monorepo
      ? `RUN ${pm.installCommand}`
      : `COPY package.json ${pm.lockfile}* ./\nRUN ${pm.installCommand}`,
    "docker-build": `RUN ${pm.run} build`,
    "next-config": monorepo
      ? `${STANDALONE}\n// Trace from the monorepo root, so packages hoisted there are part of the standalone server.\noutputFileTracingRoot: fileURLToPath(new URL("../..", import.meta.url)),`
      : STANDALONE,
    ...(monorepo ? { "next-config-imports": 'import { fileURLToPath } from "node:url";' } : {}),
  };
}

/**
 * compose names containers and volumes after the project, by default the folder: two projects in folders with the same
 * name (my-app) would share their database volume. The CLI writes a name unique to this copy into the local .env.
 */
const composeProjectName = (config: ProjectConfig) => ({
  key: "COMPOSE_PROJECT_NAME",
  example: "",
  // compose tags built images <project>-<service>: Docker allows '.' and '_' only between letters and digits ("app_",
  // "a._b" fail), runs of '-' anywhere after the first character. Names start with a letter or digit (projectNameSchema).
  local: { idPrefix: config.name.replace(/[._]/g, "-") },
  localOnly: true as const,
  description:
    "compose's project name for this copy (containers and volumes are named after it). Keep it while you want the same database volume.",
});

/** Docker: production Dockerfile (Next standalone output) + compose.yaml, for any package manager and layout. */
export const addonDocker: Module = {
  id: "addon/docker",
  when: (config) => config.addons.includes("docker"),
  implements: () => ["addon:docker"],
  env: (config) => [composeProjectName(config)],
  files: (config) => ({
    root: {
      ...TEMPLATE_FILES["addon-docker"],
      ...(config.layout === "turborepo"
        ? TEMPLATE_FILES["addon-docker-turborepo"]
        : TEMPLATE_FILES["addon-docker-single"]),
    },
  }),
  slots: dockerSlots,
};

/** The workflow's steps: only the scripts this project has (no lint step with --lint none, no test step without Vitest). */
function ciSteps(config: ProjectConfig): string {
  const pm = PACKAGE_MANAGERS[config.packageManager];
  const step = (name: string, run: string) => `- name: ${name}\n  run: ${run}`;
  return [
    `# Once ${pm.lockfile} is committed, CI installs exactly what you tested locally.`,
    step("Install", pm.installCommand),
    ...(config.lint === "none" ? [] : [step("Lint", `${pm.run} lint`)]),
    step("Type check", `${pm.run} check-types`),
    ...(config.addons.includes("vitest") ? [step("Test", `${pm.run} test`)] : []),
    step("Build", `${pm.run} build`),
  ].join("\n");
}

/** GitHub Actions: the project's checks (ciSteps) on every push to main and every PR. */
export const addonGithubActions: Module = {
  id: "addon/github-actions",
  when: (config) => config.addons.includes("github-actions"),
  implements: () => ["addon:github-actions"],
  files: { root: TEMPLATE_FILES["addon-github-actions"] },
  slots: (config) => ({
    "home-included": '"GitHub Actions CI",',
    "readme-sections": readmeCi(config),
    "ci-setup": PACKAGE_MANAGERS[config.packageManager].ciSetup,
    "ci-steps": ciSteps(config),
  }),
};

/** Vitest: `test` script and config with the app's "@/" alias. The tests of generated code come with its own modules. */
export const addonVitest: Module = {
  id: "addon/vitest",
  when: (config) => config.addons.includes("vitest"),
  implements: () => ["addon:vitest"],
  files: { web: TEMPLATE_FILES["addon-vitest"] },
  packageJson: {
    web: { scripts: { test: "vitest run", "test:watch": "vitest" }, devDependencies: ["vitest", "vite"] },
  },
  slots: (config) => ({
    "home-included": '"Vitest unit tests",',
    "readme-sections": readmeTests(config),
  }),
};

/** Agent rules: AGENTS.md (commands, layout and rules for this stack) and a CLAUDE.md that imports it. */
export const addonAgentRules: Module = {
  id: "addon/agent-rules",
  when: (config) => config.addons.includes("agent-rules"),
  implements: () => ["addon:agent-rules"],
  files: { root: TEMPLATE_FILES["addon-agent-rules"] },
  slots: (config) => ({
    "home-included": '"AGENTS.md for AI coding agents",',
    "readme-sections": README_AGENTS,
    ...agentsSlots(config),
  }),
};
