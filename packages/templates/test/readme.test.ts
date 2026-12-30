import { DEFAULTS, type ProjectConfig } from "@defied-forge/stack-config";
import { describe, expect, it } from "vitest";
import { generateProject, PACKAGE_MANAGERS as PM_PROFILES } from "../src";
import { allConfigs, codeSpans, missingPaths, pathSpans, workspaceScripts } from "./stacks";

const STACK: ProjectConfig = { name: "shop", ...DEFAULTS, addons: [...DEFAULTS.addons] };
const project = (config: Partial<ProjectConfig>) => generateProject({ ...STACK, ...config }).tree;
const readme = (config: Partial<ProjectConfig>) => (project(config).get("README.md") ?? "").replace(/\s+/g, " ");

/** Variables the README names to say they don't belong in .env, so .env.example doesn't list them. */
const NOT_IN_ENV = ["ALLOW_DEVELOPMENT_BUILD", "BETTER_AUTH_SECRETS", "BETTER_AUTH_TRUSTED_ORIGINS"];

/**
 * The README is put together from the options: each section must be true of this stack, not of the default one. Adversarial
 * review, 26/12: thousands of stacks named files, services and scripts they didn't have.
 */
describe("README, in every stack", () => {
  const projects = allConfigs().map((config) => ({ config, ...generateProject(config) }));
  const scriptNames = new Set(projects.flatMap(({ tree }) => workspaceScripts(tree).flat()));
  const wrongIn = (wrong: (tree: ReadonlyMap<string, string>, text: string, config: ProjectConfig) => string[]) =>
    // Each wrong name once, with the first stack that has it.
    [
      ...new Map(
        projects.flatMap(({ config, tree }) =>
          wrong(tree, tree.get("README.md") ?? "", config).map((name) => [name, JSON.stringify(config)] as const),
        ),
      ),
    ].slice(0, 20);

  it("names only paths the project has, or that a build or an install makes", () => {
    for (const { tree } of projects) expect(pathSpans(tree.get("README.md") ?? "").length).toBeGreaterThan(0);
    expect(
      wrongIn((tree, text, { layout, packageManager, ui, addons }) => {
        const web = layout === "turborepo" ? "apps/web/" : "";
        return missingPaths(tree, text, [
          "forge.json",
          PM_PROFILES[packageManager].lockfile,
          // The only hook in shadcn's registry: `shadcn add sidebar` writes it.
          ...(ui === "shadcn" ? [`${web}src/hooks/use-mobile.ts`] : []),
          ...(layout === "turborepo" ? ["dist/"] : []),
          ...(addons.includes("docker") ? [`${web}.next/standalone`] : []),
        ]);
      }),
    ).toEqual([]);
  });

  it("names only scripts a package.json has", () => {
    expect(scriptNames.size).toBeGreaterThan(8);
    expect(
      wrongIn((tree, text) => {
        const own = new Set(workspaceScripts(tree).flat());
        return codeSpans(text).filter((span) => scriptNames.has(span) && !own.has(span));
      }),
    ).toEqual([]);
  });

  it("names only variables .env.example lists", () => {
    expect(
      wrongIn((tree, text) => {
        const listed = tree.get(".env.example") ?? "";
        return codeSpans(text).filter(
          (span) =>
            /^[A-Z][A-Z0-9]*_[A-Z0-9_]+$/.test(span) &&
            !NOT_IN_ENV.includes(span) &&
            !new RegExp(`^${span}=`, "m").test(listed),
        );
      }),
    ).toEqual([]);
  });

  // The CLI fills these in its own .env; a clone has only .env.example. One left out and the app doesn't start, or (red
  // team, 29/12: BETTER_AUTH_SECRET under `dev`) starts with Better Auth's public default.
  it("tells whoever clones the project every variable to fill in, and no other", () => {
    const wrong = projects.flatMap(({ config, tree, env }) => {
      const text = tree.get("README.md") ?? "";
      const clone = /### In a fresh clone\n([\s\S]*?)\n## /.exec(text)?.[1];
      const toFill = env.filter(({ local, localOnly }) => local !== undefined && !localOnly).map(({ key }) => key);
      const wanted = [...toFill, ...(config.database === "postgres-drizzle" ? ["DATABASE_URL"] : [])].sort();
      const named = [...(clone ?? "").matchAll(/^- (.+?):/gm)].flatMap((line) => codeSpans(line[1] ?? ""));
      const listed = clone === undefined ? !tree.has(".env.example") : clone.includes("copy `.env.example` to `.env`");
      return listed && JSON.stringify(named.sort()) === JSON.stringify(wanted) ? [] : [{ config, named, wanted }];
    });
    expect(wrong.slice(0, 3)).toEqual([]);
  });

  it("says each thing only, and always, where it is true", () => {
    type Facts = {
      [fact in "docker" | "postgres" | "sqlite" | "db" | "auth" | "api" | "monorepo" | "eslint"]: boolean;
    };
    const claims: [RegExp, (is: Facts) => boolean][] = [
      [/PostgreSQL through Drizzle/, (is) => is.postgres],
      [/SQLite through Drizzle/, (is) => is.sqlite],
      [/API server/, (is) => is.api],
      [/API server listens on this machine only/, (is) => is.api],
      [/shared by both apps/, (is) => is.api && is.db],
      [/docker|compose/i, (is) => is.docker],
      [/docker compose up --build` runs the app[^.]*Postgres/, (is) => is.docker && is.postgres],
      [/docker compose up --build` runs the app[^.]*the API server/, (is) => is.docker && is.api],
      [/one-shot step that creates the tables/, (is) => is.docker && is.db],
      [/docker build --target api \./, (is) => is.docker && is.api],
      [/standalone/, (is) => is.docker],
      // Next copies the .env next to the app: in a monorepo it is at the root.
      [/Next copies your `\.env` into it/, (is) => is.docker && !is.monorepo],
      [/travels with compose/, (is) => is.docker && is.auth],
      [/authentication|sign-in|Better Auth/i, (is) => is.auth],
      [/typescript-eslint/, (is) => is.eslint && is.api],
      // `next dev` on its own starts neither the API nor packages/db's build.
      [/run `build` once from the root/, (is) => is.monorepo && is.db],
      [/run `dev` from `apps\/api`/, (is) => is.api],
    ];
    const wrong = projects.flatMap(({ config, tree }) => {
      const text = (tree.get("README.md") ?? "").replace(/\s+/g, " ");
      const is: Facts = {
        docker: config.addons.includes("docker"),
        postgres: config.database === "postgres-drizzle",
        sqlite: config.database === "sqlite-drizzle",
        db: config.database !== "none",
        auth: config.auth !== "none",
        api: config.layout === "turborepo" && config.backend !== "next",
        monorepo: config.layout === "turborepo",
        eslint: config.lint === "eslint",
      };
      return claims.flatMap(([claim, when]) =>
        claim.test(text) === when(is) ? [] : [`${claim} ${when(is) ? "missing" : "false"}: ${JSON.stringify(config)}`],
      );
    });
    expect(wrong.slice(0, 10)).toEqual([]);
  });

  it("names only compose services compose.yaml has", () => {
    expect(
      wrongIn((tree, text) => {
        const services = [...(tree.get("compose.yaml") ?? "").matchAll(/^ {2}(\w+):$/gm)].map((match) => match[1]);
        const named = [
          ...codeSpans(text).flatMap((span) => /^docker compose up .*\b(\w+)$/.exec(span)?.[1] ?? []),
          ...(/compose's\s+`(\w+)`\s+service/.exec(text)?.slice(1) ?? []),
        ];
        return named.filter((service) => service !== "build" && !services.includes(service));
      }),
    ).toEqual([]);
  });
});

describe("README: what each option makes true", () => {
  it("points to the sign-in notes only with authentication", () => {
    expect(readme({})).toContain('read "From a phone or a remote machine" below');
    expect(readme({ auth: "none" })).not.toMatch(/authentication|From a phone or a remote machine/);
  });

  it("says which CI steps run, and those only", () => {
    const words = { Lint: "lint", "Type check": "type check", Test: "tests", Build: "build" };
    for (const lint of ["biome", "none"] as const)
      for (const vitest of [true, false]) {
        const config = { lint, addons: ["github-actions" as const, ...(vitest ? ["vitest" as const] : [])] };
        const workflow = project(config).get(".github/workflows/ci.yml") ?? "";
        const steps = [...workflow.matchAll(/^ {6}- name: (.+)$/gm)].map((match) => match[1] ?? "");
        // The job's name is what a pull request shows: it can't promise a step that isn't there.
        expect(workflow).toMatch(/^ {4}name: Checks$/m);
        const said = / checks every push to `main` and every pull request: ([^.]+)\./.exec(readme(config))?.[1];
        const expected = Object.entries(words).flatMap(([step, word]) => (steps.includes(step) ? [word] : []));
        expect(said?.split(/, | and /)).toEqual(expected);
      }
  });

  it("says what `format` really fixes", () => {
    for (const layout of ["single", "turborepo"] as const) {
      const { format } = JSON.parse(project({ layout, lint: "eslint" }).get("package.json") ?? "").scripts;
      expect(readme({ layout, lint: "eslint" }).includes("`format` fixes both")).toBe(/eslint/.test(format));
    }
    expect(readme({ layout: "turborepo", lint: "eslint" })).toContain("`format` fixes the formatting");
  });

  it("lists the tests the project ships, and says when there are none", () => {
    const tests = (config: Partial<ProjectConfig>) =>
      [...project(config).keys()].filter((path) => path.endsWith(".test.ts"));
    const none = { auth: "none", addons: ["vitest"] } as const;
    expect(tests({ ...none, addons: [...none.addons] })).toEqual([]);
    expect(readme({ ...none, addons: [...none.addons] })).toMatch(/no tests yet: `test` passes \(`passWithNoTests`\)/);
    expect(readme({})).toContain("authentication's production checks");
    expect(readme({})).not.toContain("API client");
    const api = { layout: "turborepo", backend: "hono", auth: "none", addons: ["vitest"] } as const;
    expect(tests({ ...api, addons: [...api.addons] })).toEqual(["apps/web/src/lib/api.test.ts"]);
    expect(readme({ ...api, addons: [...api.addons] })).toContain("the API client");
    expect(readme({ ...api, addons: [...api.addons] })).not.toContain("authentication's");
  });

  it("gives this package manager's command for shadcn", () => {
    for (const packageManager of ["pnpm", "npm", "bun"] as const)
      expect(readme({ ui: "shadcn", packageManager })).toContain(
        `\`${PM_PROFILES[packageManager].exec} shadcn add <name>\``,
      );
  });

  it("keeps compose's database passwords off a deployment", () => {
    expect(readme({})).toMatch(
      /pass the variables listed in `\.env\.example` at runtime, except [^.]*`POSTGRES_PASSWORD`/,
    );
    expect(readme({ database: "sqlite-drizzle" })).not.toContain("POSTGRES_");
  });
});
