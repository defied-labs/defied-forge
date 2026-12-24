import {
  ADDONS,
  type Addon,
  AUTHS,
  BACKENDS,
  DATABASES,
  DEFAULTS,
  LAYOUTS,
  LINTERS,
  PACKAGE_MANAGERS,
  type ProjectConfig,
  projectConfigSchema,
  UI_LIBRARIES,
} from "@defied-forge/stack-config";
import { describe, expect, it } from "vitest";
import { generateProject, PACKAGE_MANAGERS as PM_PROFILES, PRISM_CLI_VERSION } from "../src";

/** Every valid stack that has the agent-rules addon. */
function agentRulesConfigs(): ProjectConfig[] {
  const others = ADDONS.filter((addon) => addon !== "agent-rules");
  const addonSets: Addon[][] = Array.from({ length: 2 ** others.length }, (_, mask) => [
    ...others.filter((_a, bit) => (mask >> bit) & 1),
    "agent-rules" as const,
  ]);
  const configs: ProjectConfig[] = [];
  for (const layout of LAYOUTS)
    for (const backend of BACKENDS)
      for (const ui of UI_LIBRARIES)
        for (const database of DATABASES)
          for (const auth of AUTHS)
            for (const addons of addonSets)
              for (const lint of LINTERS)
                for (const packageManager of PACKAGE_MANAGERS) {
                  const config = { name: "shop", layout, backend, ui, database, auth, addons, lint, packageManager };
                  if (projectConfigSchema.safeParse(config).success) configs.push(config);
                }
  return configs;
}

/** The inline code spans of a Markdown file (fenced blocks are not used in AGENTS.md). */
const codeSpans = (markdown: string) => [...markdown.matchAll(/`([^`\n]+)`/g)].map((match) => match[1] ?? "");

/**
 * Spans that name a file or folder of the project: relative paths with a slash (no spaces, URLs, routes or `@/`
 * imports), folders like `drizzle/`, and root files like `.env.example` or `compose.yaml`. `.env` isn't generated
 * (the CLI writes it).
 */
const PATH =
  /^(?:[\w.-][\w.@()[\]-]*(?:\/[\w.@()[\]-]+)+\/?|[\w.-]+\/|[\w.-]+\.(?:json|ya?ml|md|ts|mjs|example)|Dockerfile)$/;

/** The Next.js app's package.json and files: the root, or apps/web in a monorepo. */
const webDir = (config: ProjectConfig) => (config.layout === "turborepo" ? "apps/web/" : "");

/** Every package.json script name of the tree, per file. */
function workspaceScripts(tree: ReadonlyMap<string, string>): string[][] {
  return [...tree]
    .filter(([path]) => path.endsWith("package.json"))
    .map(([, content]) => Object.keys(JSON.parse(content).scripts ?? {}));
}

// The default stack: every addon, agent-rules included.
const STACK: ProjectConfig = { name: "shop", ...DEFAULTS, addons: [...DEFAULTS.addons] };

/** Written by the CLI next to the generated tree, so not in it. */
const CLI_WRITTEN = new Set(["forge.json"]);

describe("agent-rules addon", () => {
  const configs = agentRulesConfigs();

  it("ships AGENTS.md and a CLAUDE.md that only imports it, at the repository root, and only when chosen", () => {
    expect(DEFAULTS.addons).toContain("agent-rules");
    for (const layout of LAYOUTS) {
      const { tree } = generateProject({ ...STACK, layout });
      expect(tree.get("AGENTS.md")).toMatch(/^# Working in this repository\n/);
      expect(tree.get("CLAUDE.md")).toBe("@AGENTS.md\n");
      const addons = DEFAULTS.addons.filter((addon) => addon !== "agent-rules");
      const without = generateProject({ ...STACK, layout, addons }).tree;
      expect(without.has("AGENTS.md")).toBe(false);
      expect(without.has("CLAUDE.md")).toBe(false);
    }
  });

  // An agent runs what the file says: a script that doesn't exist sends it guessing.
  it("names only scripts the root package.json has, with this package manager's commands, in every stack", () => {
    for (const config of configs) {
      const { tree } = generateProject(config);
      const scripts = Object.keys(JSON.parse(tree.get("package.json") ?? "{}").scripts ?? {});
      const pm = PM_PROFILES[config.packageManager];
      const spans = codeSpans(tree.get("AGENTS.md") ?? "");
      const commands = spans.filter((span) => /^(pnpm|npm|npx|bun|bunx|yarn)\b/.test(span));
      expect(commands.length, JSON.stringify(config)).toBeGreaterThan(3);
      const web = JSON.parse(tree.get(`${webDir(config)}package.json`) ?? "{}");
      const webDeps = Object.keys({ ...web.dependencies, ...web.devDependencies });
      const rootScripts = JSON.parse(tree.get("package.json") ?? "{}").scripts ?? {};
      const wrong = commands.filter((command) => {
        if (command === pm.install) return false;
        // dlx downloads: only the Prism CLI, at the version that made the shipped components.
        if (
          command.startsWith(`${pm.dlx} `) &&
          command.split(" ")[pm.dlx.split(" ").length] === `@defied/prism-cli@${PRISM_CLI_VERSION}`
        )
          return false;
        // exec runs an installed binary: it must be a dependency of the web app.
        if (command.startsWith(`${pm.exec} `)) {
          const bin = command.split(" ")[pm.exec.split(" ").length] ?? "";
          return !webDeps.includes(bin);
        }
        if (!command.startsWith(`${pm.run} `)) return true;
        const script = command.slice(pm.run.length + 1).split(" ")[0] ?? "";
        if (!scripts.includes(script)) return true;
        // A root `turbo run x` does nothing unless some package has x.
        const turbo = /^turbo run (\S+)$/.exec(rootScripts[script] ?? "");
        return turbo !== null && workspaceScripts(tree).filter((list) => list.includes(script)).length < 2;
      });
      expect(wrong, JSON.stringify(config)).toEqual([]);
      // docker compose: only where compose.yaml has that service.
      for (const span of spans.filter((candidate) => candidate.startsWith("docker compose"))) {
        const service = span.split(" ").at(-1) ?? "";
        expect(tree.get("compose.yaml") ?? "", `${span} ${JSON.stringify(config)}`).toMatch(
          new RegExp(`^  ${service}:$`, "m"),
        );
      }
    }
  }, 60_000);

  // Layout, backend and options move files: a path that isn't there sends an agent to write it from scratch.
  it("names only paths that exist in the generated project, in every stack", () => {
    for (const config of configs) {
      const { tree } = generateProject(config);
      const paths = [...tree.keys()];
      const named = codeSpans(tree.get("AGENTS.md") ?? "").filter((span) => PATH.test(span));
      expect(named.length, JSON.stringify(config)).toBeGreaterThan(3);
      const missing = named.filter((path) => {
        if (CLI_WRITTEN.has(path)) return false;
        const bare = path.replace(/\/$/, "");
        return !paths.some((file) => file === bare || file.startsWith(`${bare}/`));
      });
      expect(missing, JSON.stringify(config)).toEqual([]);
    }
  }, 60_000);

  // Settings and variables the file tells an agent to keep or set must be the ones the project uses.
  it("names only auth settings auth.ts has and variables .env.example lists, in every stack", () => {
    for (const config of configs) {
      const { tree } = generateProject(config);
      const spans = codeSpans(tree.get("AGENTS.md") ?? "");
      const label = JSON.stringify(config);
      const auth = tree.get(`${webDir(config)}src/lib/auth.ts`) ?? "";
      for (const setting of spans.filter((span) => /^\w+: (true|false)$/.test(span)))
        expect(auth, `${setting} ${label}`).toContain(setting);
      const example = tree.get(".env.example") ?? "";
      for (const name of spans.filter((span) => /^[A-Z][A-Z0-9_]{2,}$/.test(span)))
        expect(example, `${name} ${label}`).toMatch(new RegExp(`^${name}=`, "m"));
    }
  }, 60_000);

  it("says what each option asks of an agent, and nothing about options the stack doesn't have", () => {
    const text = (config: Partial<ProjectConfig>) =>
      generateProject({ ...STACK, ...config }).tree.get("AGENTS.md") ?? "";
    // Database: migrations, never db:push.
    expect(text({})).toContain("never `pnpm db:push`");
    expect(text({ database: "none", auth: "none" })).not.toContain("db:");
    // Auth: the production checks and the verified-email rule.
    expect(text({})).toContain("src/lib/auth-env.ts");
    expect(text({ auth: "none" })).not.toMatch(/Better Auth/);
    // Tests and lint only when they exist.
    expect(text({ addons: ["agent-rules"] })).not.toContain("pnpm test");
    expect(text({ addons: ["vitest", "agent-rules"] })).toContain("`pnpm test`");
    expect(text({ lint: "none" })).not.toContain("pnpm lint");
    expect(text({ lint: "eslint" })).toContain("`pnpm format`");
    // The UI library's own add command, from the web app's folder in a monorepo.
    expect(text({ ui: "shadcn" })).toContain("`pnpm exec shadcn add <name>`");
    expect(text({ ui: "prism" })).toContain(`\`pnpm dlx @defied/prism-cli@${PRISM_CLI_VERSION} add <name>\``);
    expect(text({ layout: "turborepo", ui: "prism" })).toMatch(/prism-cli@[\d.]+ add <name>` from `apps\/web`/);
    expect(text({ layout: "turborepo", ui: "shadcn" })).toMatch(/shadcn add <name>` from `apps\/web`/);
    expect(text({ layout: "single" })).not.toContain("apps/web");
    // A separate API server only where there is one.
    expect(text({ layout: "turborepo", backend: "hono" })).toContain("`apps/api/src/index.ts`");
    expect(text({ layout: "turborepo", backend: "next" })).not.toContain("apps/api");
    // headers() before getAuth(): Better Auth must not be created while `next build` prerenders.
    for (const layout of LAYOUTS) {
      const auth = text({ layout });
      expect(auth).toContain("`const requestHeaders = await headers();`");
      expect(auth).toContain("`getAuth().api.getSession({ headers: requestHeaders })`");
      expect(auth).not.toMatch(/getSession\(\{ headers: await/);
    }
    expect(text({ layout: "turborepo", backend: "nestjs" })).toContain("`apps/api` doesn't read sessions");
  });
});
