import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { requiredSelections } from "@defied-forge/generator";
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
  projectNameSchema,
  UI_LIBRARIES,
  type UiLibrary,
} from "@defied-forge/stack-config";
import { describe, expect, it } from "vitest";
import {
  generateProject,
  MODULES,
  PACKAGE_MANAGERS as PM_PROFILES,
  PNPM_VERSION,
  PRISM_CLI_VERSION,
  VERSIONS,
} from "../src";
import { collectTemplateFiles, renderFilesModule } from "../src/embed";
import { filesHash } from "../src/files-hash";
import { TEMPLATE_FILES } from "../src/generated/files";
import { MIGRATION_DIALECTS, type MigrationDialect, migrationInputHash } from "../src/migrations";
import MIGRATIONS_LOCK from "../src/migrations.lock.json";
import { UI_GENERATED_PATHS } from "../src/ui";
import UI_LOCK from "../src/ui.lock.json";
import { uiHash } from "../src/ui-lock";

/** `forge create shop --yes`. */
const DEFAULT_STACK: ProjectConfig = { name: "shop", ...DEFAULTS, addons: [...DEFAULTS.addons] };

const MINIMAL: ProjectConfig = { ...DEFAULT_STACK, database: "none", auth: "none", addons: [], lint: "none" };

describe("embedded templates", () => {
  it("src/generated/files.ts matches templates/** (run `pnpm --filter @defied-forge/templates embed`)", () => {
    const root = fileURLToPath(new URL("../templates", import.meta.url));
    const committed = readFileSync(
      fileURLToPath(new URL("../src/generated/files.ts", import.meta.url)),
      "utf8",
    ).replace(/\r\n/g, "\n");
    expect(committed).toBe(renderFilesModule(collectTemplateFiles(root)));
  });
});

// Until 26/12 only two network tests, always skipped, compared these files with anything: a hand edit shipped unnoticed.
describe("UI components written by the pinned CLIs", () => {
  const folder = (library: UiLibrary) => TEMPLATE_FILES[`ui-${library}`] as Record<string, string>;

  it.each(["prism", "shadcn"] as const)(
    "ui-%s is exactly what its sync wrote (run `sync:%s`, never edit it)",
    (library) => {
      expect(uiHash(library, folder(library))).toBe(UI_LOCK[library]);
    },
  );

  it.each([
    ["prism", "src/components/ui/Button.tsx"],
    ["prism", "prism.json"],
    ["shadcn", "src/components/ui/button.tsx"],
    ["shadcn", "src/app/globals.css"],
  ] as const)("ui-%s: an edited, removed or added file changes the hash (%s)", (library, path) => {
    const files = folder(library);
    const { [path]: text, ...without } = files;
    expect(text).toBeDefined();
    for (const changed of [{ ...files, [path]: `${text}\n` }, without, { ...files, "src/components/ui/Extra.tsx": "" }])
      expect(uiHash(library, changed)).not.toBe(UI_LOCK[library]);
  });

  it("leaves Prism's hand-written files out: the barrel, layout and home page", () => {
    const files = folder("prism");
    for (const path of ["src/components/ui/index.ts", "src/app/layout.tsx", "src/app/page.tsx"]) {
      expect(files[path], path).toBeDefined();
      expect(uiHash("prism", { ...files, [path]: "changed" }), path).toBe(UI_LOCK.prism);
    }
  });
});

describe("golden: the default stack", () => {
  const { tree, modules, pending, env, nextSteps } = generateProject(DEFAULT_STACK);

  it("selects every default module, with nothing pending", () => {
    expect(modules).toEqual([
      "base",
      "ui/prism",
      "backend/next",
      "pm/pnpm",
      "db/postgres-drizzle",
      "auth/better-auth",
      "auth/better-auth-schema-pg",
      "lint/biome",
      "addon/docker",
      "addon/github-actions",
      "addon/vitest",
      "addon/agent-rules",
    ]);
    expect(pending).toEqual([]);
  });

  it("produces exactly this file list", () => {
    expect([...tree.keys()]).toMatchSnapshot();
  });

  it("every generated file's contents (except Prism's vendored components, covered by ui.lock.json)", () => {
    const own = [...tree].filter(([path]) => !/^src\/components\/ui\/[A-Z]\w+\.tsx$/.test(path));
    expect(Object.fromEntries(own)).toMatchSnapshot();
  });

  it("key files", () => {
    for (const path of [
      "package.json",
      "src/app/page.tsx",
      "next.config.ts",
      "src/db/schema.ts",
      "compose.yaml",
      ".github/workflows/ci.yml",
      ".env.example",
    ]) {
      expect(tree.get(path), path).toMatchSnapshot(path);
    }
    expect(tree.get("biome.json")).toContain(`schemas/${VERSIONS["@biomejs/biome"]}/schema.json`);
    expect(JSON.parse(tree.get("package.json") ?? "").packageManager).toBe(`pnpm@${PNPM_VERSION}`);
  });

  it("asks for a random local auth secret, and documents but never fills it in .env.example", () => {
    expect(env.find((variable) => variable.key === "BETTER_AUTH_SECRET")?.local).toBe("secret");
    expect(tree.get(".env.example")).toMatch(/^BETTER_AUTH_SECRET=$/m);
  });

  it("requires the client IP source in production: x-forwarded-for only in the local .env, nothing in .env.example", () => {
    expect(env.find((variable) => variable.key === "AUTH_IP_HEADER")?.local).toEqual({ value: "x-forwarded-for" });
    expect(env.find((variable) => variable.key === "TRUSTED_PROXIES")?.local).toBeUndefined();
    expect(tree.get(".env.example")).toMatch(/^AUTH_IP_HEADER=$/m);
    // Checked when the server starts (instrumentation) and again when auth is first created.
    expect(tree.get("src/instrumentation.ts")).toMatch(
      /export async function register\(\)[\s\S]*assertAuthEnv\(\);[\s\S]*process\.exit\(1\)/,
    );
    const auth = tree.get("src/lib/auth.ts") ?? "";
    expect(auth).toMatch(/function createAuth\(\) \{[^}]*?assertAuthEnv\(\);\s*const auth = betterAuth\(/);
    // Development: OAuth callbacks follow the dev server's port (devBaseURL); the startup log says what to register.
    expect(auth).toContain("baseURL: devBaseURL(),");
    expect(tree.get("src/instrumentation.ts")).toMatch(/devOAuthNotice\(enabledProviders\(\)\)/);
    // Rate limiting follows the build-time NODE_ENV, like the checks: a runtime NODE_ENV can't turn it off.
    expect(auth).toMatch(/rateLimit: \{\s*enabled: process\.env\.NODE_ENV === "production",\s*storage: "database",/);
    // Better Auth skips origin checks when TEST is set at runtime; pinned on in production builds.
    expect(auth).toContain('disableOriginCheck: process.env.NODE_ENV === "production" ? false : undefined,');
    expect(auth).toContain("ipv6Subnet: 48,");
    expect(tree.get("README.md")).toContain("AUTH_IP_HEADER");
    // src/lib/auth-env.ts validates TRUSTED_PROXIES with Better Auth's own parser.
    const dependencies = JSON.parse(tree.get("package.json") ?? "").dependencies;
    expect(dependencies["@better-auth/core"]).toBe(VERSIONS["@better-auth/core"]);
    expect(tree.get("src/lib/auth-env.ts")).toContain('from "@better-auth/core/utils/ip"');
  });

  it("the Docker stack listens on this machine only: app and database on 127.0.0.1", () => {
    const compose = tree.get("compose.yaml") ?? "";
    expect(compose).toContain('- "127.0.0.1:3000:3000"');
    expect(compose).toContain('- "127.0.0.1:5432:5432"');
    expect(compose).not.toMatch(/- "\d+:\d+"/);
  });

  it("tells the user to start Postgres and apply the migrations", () => {
    expect(nextSteps).toEqual([
      { command: "docker compose up -d --wait db", note: "start Postgres, wait until ready" },
      { script: "db:migrate", note: "create the tables" },
    ]);
  });

  it("names the project only in package.json and README", () => {
    const holders = [...tree].filter(([, content]) => content.includes("shop")).map(([path]) => path);
    expect(holders.sort()).toEqual(["README.md", "package.json"]);
  });

  it("ships dotfiles (and dot-folders) under their real names and the MIT-0 notice", () => {
    expect(tree.has(".gitignore")).toBe(true);
    expect(tree.has(".gitattributes")).toBe(true);
    expect(tree.has(".dockerignore")).toBe(true);
    expect([...tree.keys()].some((path) => path.split("/").some((segment) => segment.startsWith("dot-")))).toBe(false);
    expect(tree.get(".gitignore")).toMatch(/^\.env\*$/m);
    expect(tree.get(".gitignore")).toMatch(/^!\.env\.example$/m);
    expect(tree.get(".dockerignore")).toMatch(/^\*\*\/\.env\*$/m);
    expect(tree.get("README.md")).toContain("MIT-0");
  });
});

describe("golden: the default stack with shadcn/ui", () => {
  const config: ProjectConfig = { ...DEFAULT_STACK, ui: "shadcn" };
  const { tree, modules, pending } = generateProject(config);

  it("selects the same modules as the default, with ui/shadcn instead of ui/prism", () => {
    const prism = generateProject(DEFAULT_STACK).modules;
    expect(modules).toEqual(prism.map((id) => (id === "ui/prism" ? "ui/shadcn" : id)));
    expect(pending).toEqual([]);
  });

  it("produces exactly this file list", () => {
    expect([...tree.keys()]).toMatchSnapshot();
  });

  it("every generated file's contents (except shadcn's components, covered by ui.lock.json)", () => {
    const own = [...tree].filter(([path]) => !/^src\/components\/ui\/[a-z-]+\.tsx$/.test(path));
    expect(Object.fromEntries(own)).toMatchSnapshot();
  });

  it("dark mode follows the system: ThemeProvider sets the class globals.css's dark variant reads", () => {
    const layout = tree.get("src/app/layout.tsx") ?? "";
    expect(layout).toContain('<ThemeProvider attribute="class" defaultTheme="system" enableSystem');
    expect(layout).toContain('<html lang="en" suppressHydrationWarning>');
    // The Toaster reads the theme through next-themes' useTheme, so it must sit inside the provider.
    expect(layout.indexOf("<Toaster")).toBeGreaterThan(layout.indexOf("<ThemeProvider"));
    expect(layout.indexOf("<Toaster")).toBeLessThan(layout.indexOf("</ThemeProvider>"));
    const css = tree.get("src/app/globals.css") ?? "";
    expect(css).toContain("@custom-variant dark (&:is(.dark *));");
    expect(css).toMatch(/^\.dark \{/m);
  });

  it("ESLint, Prettier and Biome skip the same CLI-written files", () => {
    const eslint = generateProject({ ...config, lint: "eslint" }).tree;
    const eslintConfig = eslint.get("eslint.config.mjs") ?? "";
    const prettierIgnore = eslint.get(".prettierignore") ?? "";
    const biome = tree.get("biome.json") ?? "";
    for (const path of UI_GENERATED_PATHS.shadcn) {
      expect(eslintConfig, path).toContain(`"${path}/**",`);
      expect(prettierIgnore, path).toContain(`**/${path}`);
      expect(biome, path).toContain(`"!**/${path}",`);
    }
  });

  it("lint skips the hook `shadcn add sidebar` writes, but not the rest of src/hooks (the user's own hooks)", () => {
    const eslint = generateProject({ ...config, lint: "eslint" }).tree;
    const biome = tree.get("biome.json") ?? "";
    expect(biome).toContain('"!**/src/hooks/use-mobile.ts",');
    expect(eslint.get(".prettierignore")).toMatch(/^\*\*\/src\/hooks\/use-mobile\.ts$/m);
    expect(eslint.get("eslint.config.mjs")).toContain('"src/hooks/use-mobile.ts",');
    expect(biome).not.toMatch(/"!\*\*\/src\/hooks"/);
    expect(eslint.get(".prettierignore")).not.toMatch(/^\*\*\/src\/hooks\/?$/m);
  });

  it("the README tells Turborepo users to run the shadcn CLI in apps/web", () => {
    const note = "run these commands from there (`cd apps/web`)";
    expect(tree.get("README.md")).not.toContain(note);
    const turbo = generateProject({ ...config, layout: "turborepo" }).tree;
    expect(turbo.get("README.md")).toContain(note);
  });

  it("ships no Prism: no package, token, import or class", () => {
    const pkg = JSON.parse(tree.get("package.json") ?? "{}") as Record<string, Record<string, string>>;
    const deps = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
    expect(deps.filter((name) => name.includes("prism"))).toEqual([]);
    const withPrism = [...tree]
      .filter(([path]) => /\.(tsx?|css|json)$/.test(path) && path !== "forge.json")
      .filter(([, content]) => /prism/i.test(content))
      .map(([path]) => path);
    expect(withPrism).toEqual([]);
  });
});

describe("golden: minimal stack (no database, auth, addons or linter)", () => {
  const { tree, modules, pending, nextSteps } = generateProject(MINIMAL);

  it("selects only base and pnpm, leaves no empty slot behind, and needs no extra steps", () => {
    expect(modules).toEqual(["base", "ui/prism", "backend/next", "pm/pnpm"]);
    expect(pending).toEqual([]);
    expect(nextSteps).toEqual([]);
    expect(tree.has(".env.example")).toBe(false);
    expect(tree.get("src/app/page.tsx")).toMatchSnapshot();
    expect(tree.get("next.config.ts")).not.toContain("standalone");
  });
});

describe("cross-module slots", () => {
  it("Postgres + Docker without auth: compose has db, migrate and app wired, README says how to start Postgres", () => {
    const { tree } = generateProject({ ...DEFAULT_STACK, auth: "none" });
    expect(tree.get("compose.yaml")).toMatchSnapshot();
    expect(tree.get("compose.yaml")).toContain('"127.0.0.1:5432:5432"');
    // Over TCP: on first start the image's init server listens on the Unix socket only, then restarts. A socket check
    // passes during init and lets migrate connect to a server that is about to stop.
    expect(tree.get("compose.yaml")).toContain('"pg_isready -h 127.0.0.1 -U postgres -d app"');
    expect(tree.get("README.md")).toContain("docker compose up -d --wait db");
    expect(tree.get(".env.example")).not.toContain("docker");
  });

  it("README without Docker tells you to point DATABASE_URL at your own Postgres", () => {
    const readme = generateProject({ ...DEFAULT_STACK, addons: [] }).tree.get("README.md") ?? "";
    expect(readme).toContain("Set `DATABASE_URL` in the web app's `.env` to your Postgres.");
    expect(readme).not.toContain("docker compose");
  });

  it("Postgres without Better Auth still exports a module from schema.ts", () => {
    const { tree } = generateProject({ ...DEFAULT_STACK, auth: "none" });
    expect(tree.get("src/db/schema.ts")).toContain("export {};");
    expect(tree.has("src/db/auth-schema.ts")).toBe(false);
  });

  it("Postgres without Docker: no compose file, and the next step says where DATABASE_URL goes", () => {
    const { tree, nextSteps } = generateProject({ ...DEFAULT_STACK, addons: ["vitest"] });
    expect(tree.has("compose.yaml")).toBe(false);
    expect(nextSteps[0]).toEqual({ text: "Point DATABASE_URL in .env at your Postgres" });
  });

  it("Docker without a database: compose has only the app service", () => {
    const { tree } = generateProject({ ...DEFAULT_STACK, database: "none", auth: "none" });
    expect(tree.get("compose.yaml")).not.toContain("postgres");
    expect(tree.get("compose.yaml")).not.toContain("volumes:");
  });
});

/**
 * What the modules really generate today (M1). Update deliberately when a module lands,
 * together with the build test that proves it.
 */
const IMPLEMENTED_ALWAYS = [
  "layout:single",
  "layout:turborepo",
  "ui:prism",
  "ui:shadcn",
  "backend:next",
  "backend:hono",
  "backend:nestjs",
  "lint:biome",
  "lint:eslint",
  "packageManager:pnpm",
  "packageManager:npm",
  "packageManager:bun",
  "database:postgres-drizzle",
  "database:sqlite-drizzle",
  "auth:better-auth",
  "addon:docker",
  "addon:github-actions",
  "addon:vitest",
  "addon:agent-rules",
];

describe("every combination", () => {
  const configs = allConfigs();

  it("covers the full 7200-combination space", () => {
    expect(configs).toHaveLength(
      25 * UI_LIBRARIES.length * 2 ** ADDONS.length * LINTERS.length * PACKAGE_MANAGERS.length,
    );
  });

  // 7200 generations: ~2.6s locally, >5s on CI runners where turbo runs every package's tasks at once.
  it("generates without a GeneratorError, with no leftover markers, and reports pending honestly", () => {
    const leftover = /forge:slot|__[a-z][a-zA-Z0-9]*__/;
    // Exact, against a hand-kept list: a module claiming more than it generates fails here.
    const implemented = new Set(IMPLEMENTED_ALWAYS);
    for (const config of configs) {
      const label = JSON.stringify(config);
      const { tree, pending } = generateProject(config);
      // One assertion per config (not per file), listing every offending path.
      const withMarkers = [...tree].filter(([, content]) => leftover.test(content)).map(([path]) => path);
      expect(withMarkers, label).toEqual([]);
      expect(pending, label).toEqual(requiredSelections(config).filter((selection) => !implemented.has(selection)));
      expect(JSON.parse(tree.get("package.json") ?? "").name).toBe(config.name);
    }
  }, 60_000);

  it("every import resolves (files in the tree, packages in package.json) and every next-step script exists", () => {
    const seen = new Set<string>();
    for (const config of configs) {
      const { tree, nextSteps } = generateProject(config);
      const hash = createHash("sha1");
      for (const [path, content] of tree) hash.update(path).update("\0").update(content).update("\0");
      const key = hash.digest("hex");
      if (seen.has(key)) continue; // many configs produce identical trees
      seen.add(key);
      const label = JSON.stringify(config);
      const manifest = manifestAt(tree, "");
      for (const [path, content] of tree) {
        if (!/\.(ts|tsx|mts|mjs)$/.test(path)) continue;
        // Each file resolves against its own workspace: its package.json (pnpm is strict) and its "@/" root.
        const workspace = /^(apps|packages)\/[^/]+\//.exec(path)?.[0] ?? "";
        const own = manifestAt(tree, workspace);
        const packages = new Set([...Object.keys(own.dependencies ?? {}), ...Object.keys(own.devDependencies ?? {})]);
        for (const specifier of importSpecifiers(content)) {
          if (specifier.startsWith("node:")) continue;
          if (specifier.startsWith(".") || specifier.startsWith("@/")) {
            expect(resolvesInTree(tree, path, specifier, workspace), `${label}\n${path} imports ${specifier}`).toBe(
              true,
            );
          } else {
            expect(packages, `${label}\n${path} imports ${specifier}`).toContain(packageName(specifier));
          }
        }
      }
      for (const step of nextSteps) {
        if ("script" in step)
          expect(Object.keys(manifest.scripts ?? {}), `${label}: next step ${step.script}`).toContain(step.script);
      }
    }
    expect(seen.size).toBeGreaterThan(10);
  }, 60_000);

  it("every module claims only selections that exist in stack-config", () => {
    const valid = new Set(configs.flatMap((config) => requiredSelections(config)));
    for (const module of MODULES) {
      for (const config of configs) {
        if (!module.when(config)) continue;
        for (const selection of module.implements(config))
          expect(valid, `${module.id}: ${selection}`).toContain(selection);
      }
    }
  });
});

/** `import ... from "x"` (also multi-line and `import type`), `export ... from "x"`, and bare `import "x"`. */
function importSpecifiers(content: string): string[] {
  const fromClauses = [...content.matchAll(/\b(?:import|export)\b[^;]*?\bfrom\s*["']([^"']+)["']/g)].map(
    (match) => match[1] ?? "",
  );
  const sideEffects = [...content.matchAll(/^\s*import\s*["']([^"']+)["']/gm)].map((match) => match[1] ?? "");
  return [...fromClauses, ...sideEffects];
}

function packageName(specifier: string): string {
  const parts = specifier.split("/");
  return specifier.startsWith("@") ? parts.slice(0, 2).join("/") : (parts[0] ?? specifier);
}

type Manifest = Record<string, Record<string, string> | undefined>;

function manifestAt(tree: ReadonlyMap<string, string>, workspace: string): Manifest {
  return JSON.parse(tree.get(`${workspace}package.json`) ?? "{}") as Manifest;
}

/** Resolves like TypeScript's bundler resolution with the workspace's `@/* -> src/*` path: exact, extensions, or index. */
function resolvesInTree(
  tree: ReadonlyMap<string, string>,
  from: string,
  specifier: string,
  workspace: string,
): boolean {
  const base = specifier.startsWith("@/")
    ? `${workspace}src/${specifier.slice(2)}`
    : joinPosix(from.slice(0, from.lastIndexOf("/") + 1), specifier);
  // NodeNext ESM (apps/api) imports "./x.js" for the source file "./x.ts".
  const candidates = base.endsWith(".js") ? [base, `${base.slice(0, -3)}.ts`, `${base.slice(0, -3)}.tsx`] : [base];
  return candidates.some((candidate) =>
    ["", ".ts", ".tsx", "/index.ts", "/index.tsx"].some((suffix) => tree.has(`${candidate}${suffix}`)),
  );
}

function joinPosix(directory: string, relativePath: string): string {
  const segments: string[] = directory.split("/").filter(Boolean);
  for (const segment of relativePath.split("/")) {
    if (segment === "..") segments.pop();
    else if (segment !== ".") segments.push(segment);
  }
  return segments.join("/");
}

function allConfigs(): ProjectConfig[] {
  const addonSets: Addon[][] = Array.from({ length: 2 ** ADDONS.length }, (_, mask) =>
    ADDONS.filter((_a, bit) => (mask >> bit) & 1),
  );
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

// The app and its migrations used to connect as the image's superuser: SQL injection or a leaked URL then meant
// `COPY ... TO PROGRAM` (commands in the container). They use an `app` role that owns the database and nothing more.
describe("compose Postgres: the app connects without superuser", () => {
  it.each(["single", "turborepo"] as const)("%s", (layout) => {
    const { tree } = generateProject({ ...DEFAULT_STACK, layout, addons: ["docker"] });
    const compose = tree.get("compose.yaml") ?? "";
    const urls = [...compose.matchAll(/DATABASE_URL: (\S+)/g)].map((match) => match[1]);
    expect(urls.length).toBeGreaterThan(1);
    for (const url of urls) expect(url).toBe("postgres://app:app@db:5432/app");
    expect(compose).toContain("target: /docker-entrypoint-initdb.d/app-role.sql");
    expect(compose).toMatch(/CREATE ROLE app LOGIN PASSWORD 'app' NOSUPERUSER NOCREATEDB NOCREATEROLE;/);
    expect(compose).toMatch(/ALTER DATABASE app OWNER TO app;/);
    expect(tree.get(".env.example")).toMatch(/^DATABASE_URL=postgres:\/\/app:app@localhost:5432\/app$/m);
  });
});

// The superuser password was "postgres" in every generated compose.yaml: anyone reaching the port (another container
// on the host, a forwarded port) could log in with it. Now each project gets its own, in the gitignored .env.
describe("compose Postgres: a random superuser password from .env", () => {
  it.each(["single", "turborepo"] as const)("%s", (layout) => {
    const { tree, env } = generateProject({
      ...DEFAULT_STACK,
      layout,
      backend: layout === "turborepo" ? "hono" : "next",
      addons: ["docker"],
    });
    const compose = tree.get("compose.yaml") ?? "";
    expect(compose).not.toMatch(/POSTGRES_PASSWORD: postgres/);
    // Compose stops with this message when .env doesn't set it, instead of starting with an empty password.
    // biome-ignore lint/suspicious/noTemplateCurlyInString: compose's interpolation, not a JS template.
    expect(compose).toContain("POSTGRES_PASSWORD: ${POSTGRES_PASSWORD:?set POSTGRES_PASSWORD in .env}");
    const password = env.find((variable) => variable.key === "POSTGRES_PASSWORD");
    expect(password?.local).toBe("secret");
    // Not a deployment variable: the README says to pass every .env.example variable to production.
    expect(password?.localOnly).toBe(true);
    expect(tree.get(".env.example")).not.toContain("POSTGRES_PASSWORD");
    // The app and the API load .env through env_file: the superuser's password is blanked for them.
    const services = compose.split(/^ {2}(?=[a-z]+:$)/m);
    for (const name of layout === "turborepo" ? ["app", "api"] : ["app"]) {
      const service = services.find((block) => block.startsWith(`${name}:`)) ?? "";
      expect(service, name).toContain("env_file:");
      expect(service, name).toMatch(/^ {6}POSTGRES_PASSWORD: ""$/m);
    }
    expect(services.find((block) => block.startsWith("db:"))).not.toContain('POSTGRES_PASSWORD: ""');
  });

  it("is not asked for without compose", () => {
    for (const config of [
      { ...DEFAULT_STACK, addons: [] },
      { ...DEFAULT_STACK, database: "sqlite-drizzle" as const, addons: ["docker" as const] },
    ]) {
      const { tree, env } = generateProject(config);
      expect(env.map((variable) => variable.key)).not.toContain("POSTGRES_PASSWORD");
      expect(tree.get(".env.example") ?? "").not.toContain("POSTGRES_PASSWORD");
    }
  });
});

// compose names volumes after the project (the folder by default): two my-app folders shared one database.
describe("compose project name: unique per copy, from the local .env", () => {
  it.each(["postgres-drizzle", "sqlite-drizzle", "none"] as const)("%s", (database) => {
    const auth = database === "none" ? ("none" as const) : DEFAULT_STACK.auth;
    const { tree, env } = generateProject({ ...DEFAULT_STACK, name: "my.app", database, auth, addons: ["docker"] });
    const name = env.find((variable) => variable.key === "COMPOSE_PROJECT_NAME");
    // compose refuses dots in project names.
    expect(name?.local).toEqual({ idPrefix: "my-app" });
    expect(name?.localOnly).toBe(true);
    expect(tree.get(".env.example") ?? "").not.toContain("COMPOSE_PROJECT_NAME");
  });

  // compose tags the app/api images <project>-<service>; Docker refuses '.', '_' or '__' that isn't between letters
  // and digits (red-team: "app_" and "a._b" broke `docker compose build`).
  it.each(["app_", "a._b", "my.app", "x__y", "a-.b", "9_", "a", "my-app"])("%s builds a valid image tag", (name) => {
    expect(projectNameSchema.safeParse(name).success).toBe(true);
    const { env } = generateProject({ ...DEFAULT_STACK, name, addons: ["docker"] });
    const local = env.find((variable) => variable.key === "COMPOSE_PROJECT_NAME")?.local;
    const prefix = local !== undefined && typeof local === "object" && "idPrefix" in local ? local.idPrefix : "";
    for (const service of ["app", "api"]) {
      expect(`${prefix}-deadbeef-${service}`).toMatch(/^[a-z0-9]+((\.|_|__|-+)[a-z0-9]+)*$/);
    }
  });

  it("is not asked for without Docker", () => {
    const { env } = generateProject({ ...DEFAULT_STACK, addons: [] });
    expect(env.map((variable) => variable.key)).not.toContain("COMPOSE_PROJECT_NAME");
  });
});

describe("next.config.ts: security headers on every response", () => {
  it.each(["single", "turborepo"] as const)("%s", (layout) => {
    const { tree } = generateProject({ ...DEFAULT_STACK, layout, addons: ["docker"] });
    const config = tree.get(layout === "single" ? "next.config.ts" : "apps/web/next.config.ts") ?? "";
    expect(config).toContain("poweredByHeader: false,");
    expect(config).toMatch(/source: "\/:path\*"/);
    for (const header of ["X-Content-Type-Options", "X-Frame-Options", "Referrer-Policy", "Strict-Transport-Security"])
      expect(config, header).toContain(`key: "${header}"`);
    expect(config).toContain(`value: "frame-ancestors 'none'"`);
    // HSTS only in production builds.
    expect(config).toMatch(/process\.env\.NODE_ENV === "production"[\s\S]*Strict-Transport-Security/);
  });
});

// With either setting, a client that reaches the app's port directly sends its own header (or its own
// x-forwarded-for, which Next passes on as sent) and picks its IP: the README must say so for both, and how to bind.
describe("README, Deploying: the proxy must be the only way in", () => {
  it("says it for AUTH_IP_HEADER and TRUSTED_PROXIES, with how to keep the port private", () => {
    const readme = generateProject(DEFAULT_STACK).tree.get("README.md") ?? "";
    const deploying = readme.slice(readme.indexOf("### Deploying"));
    expect(deploying).toMatch(/AUTH_IP_HEADER[\s\S]*TRUSTED_PROXIES[\s\S]*only way to reach the app/);
    expect(deploying).toMatch(/next start -H 127\.0\.0\.1/);
    expect(deploying).toMatch(/HOSTNAME=127\.0\.0\.1/);
    expect(deploying).toMatch(/-p 127\.0\.0\.1:3000:3000/);
  });

  // Red team, 28/12: `start` takes every interface, so anyone on the same Wi-Fi skipped the tunnel and sent a new
  // cf-connecting-ip with every password they tried.
  it("tells who tries it from a phone through a tunnel to bind the server to this machine", () => {
    const readme = generateProject(DEFAULT_STACK).tree.get("README.md") ?? "";
    const phone = readme.slice(readme.indexOf("### From a phone"), readme.indexOf("### Email"));
    expect(phone).toMatch(/tunnel[\s\S]*next start -H 127\.0\.0\.1/);
  });
});

// drizzle-kit studio (every version up to 1.0.0-rc.6) answers any website with `Access-Control-Allow-Origin: *` and
// Private Network Access allowed, and runs whatever SQL it is sent: a page open in the browser reads or rewrites the
// database (with the compose superuser, runs commands). No project ships a script for it.
describe("drizzle-kit studio", () => {
  it("is no script or task in any generated project, and the README says why", () => {
    const configs = allConfigs().filter((config) => config.database !== "none");
    expect(configs.length).toBeGreaterThan(0);
    for (const config of configs) {
      const { tree } = generateProject(config);
      // package.json scripts, turbo.json tasks, CI steps...: only the Markdown docs may name it (to warn).
      for (const [path, content] of tree)
        if (!path.endsWith(".md")) expect(content, `${config.layout} ${path}`).not.toMatch(/studio/);
      expect(tree.get("README.md"), config.layout).toMatch(/drizzle-kit studio[\s\S]*any website/);
    }
  }, 60_000); // Thousands of generations: ~1s locally, over 5s on CI runners (see "every combination").
});

describe("production: migrations on deploy, rate limits in the database", () => {
  it("the shipped migrations match the auth schemas (run `pnpm --filter @defied-forge/templates sync:migrations`)", () => {
    for (const dialect of Object.keys(MIGRATION_DIALECTS) as MigrationDialect[]) {
      const files = TEMPLATE_FILES[MIGRATION_DIALECTS[dialect].schemaTemplate] as Record<string, string>;
      expect(migrationInputHash(dialect, files["src/db/auth-schema.ts"] ?? "", VERSIONS), dialect).toBe(
        MIGRATIONS_LOCK[dialect].input,
      );
    }
  });

  // The SQL itself is locked too: a statement appended to 0000_init.sql (or a changed journal) ships to every project.
  it("the shipped migration files are the ones sync:migrations wrote", () => {
    for (const dialect of Object.keys(MIGRATION_DIALECTS) as MigrationDialect[]) {
      const shipped = TEMPLATE_FILES[`migrations-${dialect}`] as Record<string, string>;
      expect(Object.keys(shipped), dialect).toContain("drizzle/0000_init.sql");
      expect(filesHash(shipped), dialect).toBe(MIGRATIONS_LOCK[dialect].sql);
      const tampered = {
        ...shipped,
        "drizzle/0000_init.sql": `${shipped["drizzle/0000_init.sql"]}\nGRANT ALL ON ALL TABLES IN SCHEMA public TO PUBLIC;`,
      };
      expect(filesHash(tampered), dialect).not.toBe(MIGRATIONS_LOCK[dialect].sql);
      expect(filesHash({ ...shipped, "drizzle/0001_x.sql": "" }), dialect).not.toBe(MIGRATIONS_LOCK[dialect].sql);
    }
  });

  it("drizzle/ sits next to drizzle.config: the initial migration with auth, an empty journal without", () => {
    const withAuth = generateProject(DEFAULT_STACK).tree;
    expect(withAuth.get("drizzle/0000_init.sql")).toContain('CREATE TABLE "rate_limit"');
    expect(withAuth.get("drizzle/0000_init.sql")).toContain('CREATE TABLE "user"');
    expect(JSON.parse(withAuth.get("drizzle/meta/_journal.json") ?? "").entries).toHaveLength(1);

    // Better Auth prunes expired counters with `DELETE ... WHERE last_request < cutoff` on every new window.
    expect(withAuth.get("drizzle/0000_init.sql")).toContain(
      'CREATE INDEX "rate_limit_last_request_idx" ON "rate_limit" USING btree ("last_request")',
    );

    const turbo = generateProject({ ...DEFAULT_STACK, layout: "turborepo", database: "sqlite-drizzle" }).tree;
    expect(turbo.get("packages/db/drizzle/0000_init.sql")).toContain("CREATE TABLE `rate_limit`");
    expect(turbo.get("packages/db/drizzle/0000_init.sql")).toContain(
      "CREATE INDEX `rate_limit_last_request_idx` ON `rate_limit` (`last_request`)",
    );

    const noAuth = generateProject({ ...DEFAULT_STACK, auth: "none" }).tree;
    expect([...noAuth.keys()].filter((path) => path.startsWith("drizzle/"))).toEqual(["drizzle/meta/_journal.json"]);
    expect(JSON.parse(noAuth.get("drizzle/meta/_journal.json") ?? "").entries).toEqual([]);
  });

  it("compose's migrate service and the first next step apply migrations, never db:push", () => {
    for (const database of ["postgres-drizzle", "sqlite-drizzle"] as const) {
      const { tree, nextSteps } = generateProject({ ...DEFAULT_STACK, database });
      const compose = tree.get("compose.yaml") ?? "";
      expect(compose, database).toMatch(/db:migrate/);
      expect(compose, database).not.toContain("db:push");
      expect(
        nextSteps.map((step) => ("script" in step ? step.script : "")),
        database,
      ).toContain("db:migrate");
      expect(
        nextSteps.map((step) => ("script" in step ? step.script : "")),
        database,
      ).not.toContain("db:push");
    }
  });

  it("drizzle-kit's generated meta is left alone by Biome and Prettier", () => {
    expect(generateProject(DEFAULT_STACK).tree.get("biome.json")).toContain('"!**/drizzle/meta"');
    expect(generateProject({ ...DEFAULT_STACK, lint: "eslint" }).tree.get(".prettierignore")).toContain(
      "**/drizzle/meta",
    );
  });

  it("Better Auth keeps its rate-limit counters in the database, with the table in both schemas", () => {
    const auth = generateProject(DEFAULT_STACK).tree.get("src/lib/auth.ts") ?? "";
    expect(auth).toMatch(/rateLimit: \{\s*enabled: process\.env\.NODE_ENV === "production",\s*storage: "database",/);
    // The resend rule first: Better Auth applies the first key that matches.
    expect(auth).toContain(
      `customRules: {
        "/sign-up/email": { window: 600, max: 5 },
        "/send-verification-email": { window: 600, max: 3 },
        "/request-password-reset": { window: 600, max: 3 },
        "/**": countAuthEndpoints,
      },`,
    );
    expect(auth).toContain("requireEmailVerification: true");
    // The link alone must not verify: whoever registered the address first would get a verified account.
    expect(auth).toContain('disabledPaths: ["/verify-email"]');
    expect(auth).toContain("sendOnSignIn: false");
    expect(auth).toContain("endpoints = auth.api;");
    expect(auth).toContain("encryptOAuthTokens: true");
    expect(auth).toContain("hooks: { before: beforeRequest }");
    expect(generateProject(DEFAULT_STACK).tree.get("src/db/auth-schema.ts")).toMatch(/pgTable\(\s*"rate_limit"/);
    expect(generateProject({ ...DEFAULT_STACK, database: "sqlite-drizzle" }).tree.get("src/db/auth-schema.ts")).toMatch(
      /sqliteTable\(\s*"rate_limit"/,
    );
  });
});

describe("OAuth: GitHub and Google wired into Better Auth, off without credentials", () => {
  it("auth.ts takes socialProviders from the configured env, in both layouts", () => {
    for (const layout of ["single", "turborepo"] as const) {
      const { tree } = generateProject({ ...DEFAULT_STACK, layout });
      const web = layout === "single" ? "" : "apps/web/";
      const auth = tree.get(`${web}src/lib/auth.ts`) ?? "";
      expect(auth, layout).toContain("socialProviders: socialProviders(dropExpiredAccount),");
      // Unverified email sign-ups are never linked to an OAuth sign-in with the same email (account takeover).
      expect(auth, layout).toContain("accountLinking: { requireLocalEmailVerified: true }");
      const oauth = tree.get(`${web}src/lib/oauth.ts`) ?? "";
      expect(oauth).toContain("credentials(process.env.GITHUB_CLIENT_ID, process.env.GITHUB_CLIENT_SECRET)");
      expect(oauth).toContain("credentials(process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_CLIENT_SECRET)");
    }
  });

  it("the pages read the providers per request and pass them to the form", () => {
    const { tree } = generateProject(DEFAULT_STACK);
    for (const page of ["sign-in", "sign-up"]) {
      const source = tree.get(`src/app/(auth)/${page}/page.tsx`) ?? "";
      expect(source, page).toContain("await connection();");
      expect(source, page).toContain("providers={enabledProviders()}");
    }
    expect(tree.get("src/components/auth/use-auth-form.ts")).toContain("authClient.signIn.social({ provider");
  });

  it(".env.example documents the four variables empty, with the callback URLs; the local .env has no secret for them", () => {
    const { tree, env } = generateProject(DEFAULT_STACK);
    const example = tree.get(".env.example") ?? "";
    for (const key of ["GITHUB_CLIENT_ID", "GITHUB_CLIENT_SECRET", "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"]) {
      expect(example).toMatch(new RegExp(`^${key}=$`, "m"));
      expect(env.find((variable) => variable.key === key)?.local, key).toBeUndefined();
    }
    expect(example).toContain("http://localhost:3000/api/auth/callback/github");
    expect(example).toContain("http://localhost:3000/api/auth/callback/google");
    expect(tree.get("README.md")).toContain("### Sign in with GitHub or Google");
  });

  it("no OAuth variables without Better Auth", () => {
    expect(generateProject({ ...DEFAULT_STACK, auth: "none" }).tree.get(".env.example") ?? "").not.toContain(
      "GITHUB_CLIENT_ID",
    );
  });
});

describe("Turborepo: web, API and the shared database", () => {
  const turbo: ProjectConfig = { ...DEFAULT_STACK, layout: "turborepo", backend: "hono" };

  it("puts the database in packages/db (@repo/db), imported by both apps", () => {
    const { tree, envDir } = generateProject(turbo);
    for (const path of [
      "packages/db/src/index.ts",
      "packages/db/src/schema.ts",
      "packages/db/src/auth-schema.ts",
      "packages/db/drizzle.config.ts",
      "packages/db/tsup.config.ts",
    ]) {
      expect(tree.has(path), path).toBe(true);
    }
    expect([...tree.keys()].some((path) => path.startsWith("apps/web/src/db/"))).toBe(false);
    expect(JSON.parse(tree.get("packages/db/package.json") ?? "").name).toBe("@repo/db");
    expect(JSON.parse(tree.get("apps/web/package.json") ?? "").dependencies["@repo/db"]).toBe("workspace:*");
    expect(JSON.parse(tree.get("apps/api/package.json") ?? "").dependencies["@repo/db"]).toBe("workspace:*");
    expect(tree.get("apps/web/src/lib/auth.ts")).toContain('import { db } from "@repo/db";');
    expect(tree.get("packages/db/drizzle.config.ts")).toContain('process.loadEnvFile("../../.env")');
    // One .env for every app, at the root.
    expect(envDir).toBe("");
    expect(tree.get(".env.example")).toContain("API_URL=http://localhost:4000");
  });

  it("the README names the paths as they are in the monorepo: packages/db/drizzle/, test:watch in apps/web", () => {
    const readme = generateProject(turbo).tree.get("README.md") ?? "";
    expect(readme).toContain("applies the migrations in `packages/db/drizzle/`");
    expect(readme).toContain("writes a new migration to `packages/db/drizzle/`");
    expect(readme).not.toMatch(/[^/]`drizzle\/`/);
    expect(readme).toContain("`test:watch` reruns on change (run it in `apps/web`, where the tests are)");
    const single = generateProject(DEFAULT_STACK).tree.get("README.md") ?? "";
    expect(single).toContain("applies the migrations in `drizzle/`");
    expect(single).not.toContain("apps/web");
  });

  it("npm links the workspace package with a plain range (it has no workspace: protocol)", () => {
    const { tree } = generateProject({ ...turbo, packageManager: "npm" });
    expect(JSON.parse(tree.get("apps/api/package.json") ?? "").dependencies["@repo/db"]).toBe("*");
  });

  it.each(["hono", "nestjs"] as const)(
    "the %s server listens on API_PORT (PORT, the web app's in development, only in production); compose pins 4000",
    (backend) => {
      const { tree } = generateProject({ ...turbo, backend });
      const entry = tree.get(backend === "hono" ? "apps/api/src/index.ts" : "apps/api/src/main.ts") ?? "";
      expect(entry).toContain(
        'Number(process.env.API_PORT || (process.env.NODE_ENV === "production" && process.env.PORT) || 4000)',
      );
      expect(entry.match(/process\.env\.PORT\b/g)).toHaveLength(1);
      expect(tree.get(".env.example")).toMatch(/^API_PORT=4000$/m);
      // The image leaves the port to the host (PORT on Heroku, Cloud Run...), 4000 when it sets none.
      expect(tree.get("Dockerfile")).toMatch(/FROM build AS api\n(?:.*\n)*?ENV NODE_ENV=production\n/);
      expect(tree.get("Dockerfile")).not.toContain("API_PORT");
      // compose's environment wins over env_file: a local API_PORT can't move the container off its published port.
      expect(tree.get("compose.yaml")).toMatch(/^ {6}API_PORT: "4000"$/m);
    },
  );

  it("compose: the API reaches the database by service name, the web app reaches the API", () => {
    const compose = generateProject(turbo).tree.get("compose.yaml") ?? "";
    expect(compose).toMatchSnapshot();
    expect(compose).toContain("API_URL: http://api:4000");
    expect(compose.match(/DATABASE_URL: postgres:\/\/app:app@db:5432\/app/g)?.length).toBe(3); // app, api, migrate
    expect(compose).toContain("working_dir: /app/packages/db");
    expect(compose).toContain('- "127.0.0.1:4000:4000"');
    expect(compose).not.toMatch(/- "\d+:\d+"/);
  });

  it("SQLite: every app opens the same file at the root", () => {
    const { tree } = generateProject({ ...turbo, database: "sqlite-drizzle" });
    expect(tree.get(".env.example")).toContain("DATABASE_URL=file:../../local.db");
    expect(tree.get("compose.yaml")).toContain("- sqlite:/app/data");
  });

  it("an API without a database reports plain health and doesn't depend on @repo/db", () => {
    const { tree } = generateProject({ ...turbo, database: "none", auth: "none" });
    expect(tree.get("apps/api/src/health.ts")).not.toContain("@repo/db");
    expect(JSON.parse(tree.get("apps/api/package.json") ?? "").dependencies["@repo/db"]).toBeUndefined();
    expect([...tree.keys()].some((path) => path.startsWith("packages/"))).toBe(false);
  });

  it("the home page shows the API up whenever it answers, even when only its database is down (503, ok: false)", () => {
    const { tree } = generateProject(turbo);
    const status = tree.get("apps/web/src/components/api-status.tsx") ?? "";
    expect(status).toContain('health === null ? "unreachable" : "up"');
    expect(status).not.toContain("health.ok ?");
    // A failed ping says why in the API's log instead of a bare "down".
    expect(tree.get("packages/db/src/index.ts")).toContain('console.error("Database ping failed:"');
  });

  it("a change to the root .env invalidates turbo's build cache (task inputs are relative to each package)", () => {
    const turboJson = JSON.parse(generateProject(turbo).tree.get("turbo.json") ?? "");
    expect(turboJson.tasks.build.inputs).toContain("$TURBO_ROOT$/.env*");
  });

  it("dev rebuilds @repo/db on change, without cleaning the dist/ the running apps import", () => {
    const { tree } = generateProject(turbo);
    expect(JSON.parse(tree.get("packages/db/package.json") ?? "").scripts.dev).toBe("tsup --watch");
    expect(tree.get("packages/db/tsup.config.ts")).toContain("clean: !options.watch");
  });

  it("README points at packages/db and the root .env, never at the single-app paths", () => {
    for (const database of ["postgres-drizzle", "sqlite-drizzle"] as const) {
      const readme = generateProject({ ...turbo, database }).tree.get("README.md") ?? "";
      expect(readme, database).toContain("`packages/db/src/schema.ts`");
      expect(readme, database).not.toContain("`src/db/schema.ts`");
      expect(readme, database).not.toContain("web app's `.env`");
    }
    expect(generateProject(turbo).tree.get("README.md")).toContain("in the root `.env`");
  });
});

describe("GitHub Actions in generated projects", () => {
  // This repository's own workflows: Dependabot keeps them current, and generated projects use the same commits.
  const workflows = fileURLToPath(new URL("../../../.github/workflows", import.meta.url));
  const repoPins = new Map(
    readdirSync(workflows)
      .flatMap((file) => [...readFileSync(join(workflows, file), "utf8").matchAll(/uses: ([\w./-]+)@([0-9a-f]{40})/g)])
      .map((match) => [match[1] ?? "", match[2] ?? ""]),
  );

  it.each(PACKAGE_MANAGERS)(
    "%s: every action is pinned to a full commit SHA with its version, like this repo's",
    (pm) => {
      const ci =
        generateProject({ ...DEFAULT_STACK, packageManager: pm, addons: ["github-actions"] }).tree.get(
          ".github/workflows/ci.yml",
        ) ?? "";
      const uses = [...ci.matchAll(/uses: (\S+)(.*)$/gm)];
      expect(uses.length).toBeGreaterThanOrEqual(2);
      for (const [, ref = "", comment = ""] of uses) {
        const [action = "", sha = ""] = ref.split("@");
        expect(sha, ref).toMatch(/^[0-9a-f]{40}$/);
        expect(comment, ref).toMatch(/^ # v\d+(\.\d+){0,2}$/);
        expect(repoPins.get(action), `${action}: pin it to the commit this repository's workflows use`).toBe(sha);
      }
    },
  );

  // Adversarial, 22/12: checkout leaves the job's token in .git/config, where every later step (the install's
  // packages, the build, the tests) can read it. The generated CI never pushes, so it never needs it.
  it.each(PACKAGE_MANAGERS)("%s: checkout keeps no credentials for later steps", (pm) => {
    const ci =
      generateProject({ ...DEFAULT_STACK, packageManager: pm, addons: ["github-actions"] }).tree.get(
        ".github/workflows/ci.yml",
      ) ?? "";
    const checkouts = [...ci.matchAll(/uses: actions\/checkout@\S+.*\n((?: {8}.*\n)*)/g)];
    expect(checkouts.length).toBeGreaterThan(0);
    for (const [, block = ""] of checkouts)
      expect(block).toMatch(/^ {8}with:\n(?: {10}#.*\n)* {10}persist-credentials: false$/m);
  });

  // Red team, 23/12: setup-bun caches its own binary by default and runs it (with the job token in its env) on every
  // later run. A dependency's install script could overwrite it once and stay for good.
  it("bun: setup-bun keeps no cache", () => {
    const ci =
      generateProject({ ...DEFAULT_STACK, packageManager: "bun", addons: ["github-actions"] }).tree.get(
        ".github/workflows/ci.yml",
      ) ?? "";
    const steps = [...ci.matchAll(/uses: oven-sh\/setup-bun@\S+.*\n((?: {8}.*\n)*)/g)];
    expect(steps).toHaveLength(1);
    for (const [, block = ""] of steps) expect(block).toMatch(/^ {10}no-cache: true$/m);
  });
});

describe("setup-node in generated CI", () => {
  // setup-node >= 5 turns on its npm cache by itself when package.json has "packageManager": "npm@...", and fails the
  // job when there is no lockfile yet (projects created without --install). Turborepo projects always set the field.
  it.each(PACKAGE_MANAGERS.flatMap((pm) => (["single", "turborepo"] as const).map((layout) => [pm, layout] as const)))(
    "%s / %s: the automatic package-manager cache is off",
    (pm, layout) => {
      const ci =
        generateProject({ ...DEFAULT_STACK, packageManager: pm, layout, addons: ["github-actions"] }).tree.get(
          ".github/workflows/ci.yml",
        ) ?? "";
      const step = /- uses: actions\/setup-node@\S+.*\n((?: {8,}.*\n)*)/.exec(ci)?.[1] ?? "";
      expect(ci).toContain("actions/setup-node@");
      expect(step).toMatch(/^ +package-manager-cache: false$/m);
    },
  );
});

// The Vitest addon's tests must test generated code: an auth project ships the tests of its production guards.
describe("lint configs", () => {
  // biome.json is plain JSON (no comments, unlike biome.jsonc): Biome refuses to start on anything else.
  it.each(BACKENDS)("Biome (%s) reads .gitignore and Tailwind v4 at-rules, from strict JSON", (backend) => {
    const layout = backend === "nestjs" ? "turborepo" : "single";
    const biome = JSON.parse(generateProject({ ...DEFAULT_STACK, layout, backend }).tree.get("biome.json") ?? "");
    expect(biome.vcs).toEqual({ enabled: true, clientKind: "git", useIgnoreFile: true });
    expect(biome.css).toEqual({ parser: { tailwindDirectives: true } });
  });

  it.each(LAYOUTS)("ESLint (%s) reads the root .gitignore from its own folder, in every app", (layout) => {
    const config: ProjectConfig = { ...DEFAULT_STACK, layout, backend: "hono", lint: "eslint" };
    const { tree } = generateProject(config);
    const apps = layout === "turborepo" ? ["apps/web/", "apps/api/"] : [""];
    for (const dir of apps) {
      const eslint = tree.get(`${dir}eslint.config.mjs`) ?? "";
      const up = dir === "" ? "./" : "../../";
      expect(eslint, dir).toContain(
        `includeIgnoreFile(fileURLToPath(new URL("${up}.gitignore", import.meta.url)), { gitignoreResolution: true }),`,
      );
      expect(JSON.parse(tree.get(`${dir}package.json`) ?? "").devDependencies["@eslint/config-helpers"], dir).toBe(
        VERSIONS["@eslint/config-helpers"],
      );
    }
  });
});

describe("Node engines", () => {
  // @eslint/config-helpers and @eslint/core (the ESLint stacks) declare ^20.19 || ^22.13 || >=24.
  it.each(LAYOUTS)("every %s package.json declares ^22.13.0 || >=24", (layout) => {
    const { tree } = generateProject({ ...DEFAULT_STACK, layout, backend: "hono", lint: "eslint" });
    const manifests = [...tree].filter(
      ([path]) => path.endsWith("package.json") && path.startsWith(layout === "single" ? "package" : "apps/"),
    );
    expect(manifests.length).toBe(layout === "single" ? 1 : 2);
    for (const [path, content] of manifests)
      expect(JSON.parse(content).engines, path).toEqual({ node: "^22.13.0 || >=24" });
  });
});

describe("README: Prism", () => {
  it.each(PACKAGE_MANAGERS)("%s: adds components with the project's runner and the Prism CLI that made them", (pm) => {
    const readme = generateProject({ ...DEFAULT_STACK, packageManager: pm }).tree.get("README.md") ?? "";
    expect(readme).toContain(`\`${PM_PROFILES[pm].dlx} @defied/prism-cli@${PRISM_CLI_VERSION} add <name>\``);
    expect(readme).not.toMatch(/prism-cli add/);
  });
});

describe("tests shipped with the vitest addon", () => {
  const AUTH_STACK: ProjectConfig = { ...DEFAULT_STACK, database: "sqlite-drizzle", auth: "better-auth" };
  it.each(LAYOUTS)("%s: an auth project ships auth-env.test.ts next to auth-env.ts", (layout) => {
    const { tree } = generateProject({ ...AUTH_STACK, layout, addons: ["vitest"] });
    const lib = layout === "turborepo" ? "apps/web/src/lib" : "src/lib";
    expect(tree.has(`${lib}/auth-env.ts`)).toBe(true);
    const shipped = TEMPLATE_FILES["auth-better-auth"]["src/lib/auth-env.test.ts"];
    expect(shipped).toMatch(/from "\.\/auth-env"/);
    expect(tree.get(`${lib}/auth-env.test.ts`)).toBe(shipped);
  });

  it.each(LAYOUTS)("%s: an auth project ships the email sender's tests next to it", (layout) => {
    const { tree } = generateProject({ ...AUTH_STACK, layout, addons: ["vitest"] });
    const email = layout === "turborepo" ? "apps/web/src/lib/email" : "src/lib/email";
    const shipped = TEMPLATE_FILES["auth-better-auth"]["src/lib/email/send-email.test.ts"];
    expect(shipped).toMatch(/from "\.\/send-email"/);
    expect(tree.get(`${email}/send-email.test.ts`)).toBe(shipped);
    expect(tree.has(`${email}/send-email.ts`)).toBe(true);
  });

  // site.test.ts only checked that SITE_NAME equals package.json's name (test-authenticator, 22/12): gone. A separate
  // API server's client is real code with failure paths: its test ships wherever it does.
  it.each(LAYOUTS.flatMap((layout) => BACKENDS.map((backend) => [layout, backend] as const)))(
    "%s + %s: the API client's test ships next to it, and no example test ships anywhere",
    (layout, backend) => {
      const { tree } = generateProject({ ...DEFAULT_STACK, layout, backend, addons: ["vitest"] });
      const client = [...tree.keys()].find((path) => path.endsWith("src/lib/api.ts"));
      const tests = [...tree.keys()].filter((path) => /\.test\.tsx?$/.test(path));
      expect(tests.filter((path) => path.endsWith("site.test.ts"))).toEqual([]);
      if (client) {
        expect(tree.get(client.replace(/\.ts$/, ".test.ts"))).toBe(
          TEMPLATE_FILES["web-api-client"]["src/lib/api.test.ts"],
        );
      }
      expect(tests.some((path) => path.endsWith("api.test.ts"))).toBe(client !== undefined);
      // Every shipped test sits next to the module it tests.
      for (const test of tests) expect(tree.has(test.replace(/\.test\.(tsx?)$/, ".$1")), test).toBe(true);
    },
  );

  it("a stack with nothing worth testing ships no test, and `test` still passes (passWithNoTests)", () => {
    const { tree } = generateProject({ ...DEFAULT_STACK, database: "none", auth: "none", addons: ["vitest"] });
    expect([...tree.keys()].filter((path) => /\.test\.tsx?$/.test(path))).toEqual([]);
    expect(tree.get("vitest.config.ts")).toMatch(/passWithNoTests: true/);
    expect(tree.get("README.md")).toContain("passWithNoTests");
  });

  it.each(LAYOUTS.flatMap((layout) => BACKENDS.map((backend) => [layout, backend] as const)))(
    "%s + %s: without the vitest addon no test is shipped (vitest isn't installed)",
    (layout, backend) => {
      const { tree } = generateProject({ ...AUTH_STACK, layout, backend, addons: [] });
      expect([...tree.keys()].filter((path) => /\.test\.tsx?$/.test(path))).toEqual([]);
    },
  );
});
