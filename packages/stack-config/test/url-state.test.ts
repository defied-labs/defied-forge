import { describe, expect, it } from "vitest";
import {
  buildCreateCommand,
  configFromSearchParams,
  DEFAULT_PROJECT_NAME,
  DEFAULTS,
  type ProjectConfig,
  projectConfigSchema,
  RUN_DEFAULTS,
  searchParamsFromConfig,
} from "../src";

const DEFAULT_CONFIG: ProjectConfig = { name: DEFAULT_PROJECT_NAME, ...DEFAULTS, addons: [...DEFAULTS.addons] };

const SHOP: ProjectConfig = {
  name: "shop",
  layout: "turborepo",
  backend: "hono",
  ui: "shadcn",
  database: "sqlite-drizzle",
  auth: "better-auth",
  addons: ["docker", "vitest"],
  lint: "eslint",
  packageManager: "bun",
};

const parse = (query: string) => configFromSearchParams(new URLSearchParams(query));
const fullQuery = (overrides: Record<string, string>) => {
  const params = searchParamsFromConfig(SHOP);
  for (const [key, value] of Object.entries(overrides)) params.set(key, value);
  return params.toString();
};

describe("searchParamsFromConfig", () => {
  it("lists every option under its CLI flag name, in wizard order, run options last", () => {
    expect(searchParamsFromConfig(SHOP, { git: false, install: true }).toString()).toBe(
      "name=shop&layout=turborepo&backend=hono&ui=shadcn&db=sqlite-drizzle&auth=better-auth&addons=docker%2Cvitest" +
        "&lint=eslint&pm=bun&git=false&install=true",
    );
  });

  it("lists defaults too, so a shared link keeps its meaning when a default changes", () => {
    const params = searchParamsFromConfig(DEFAULT_CONFIG);
    expect([...params.keys()]).toEqual([
      "name",
      "layout",
      "backend",
      "ui",
      "db",
      "auth",
      "addons",
      "lint",
      "pm",
      "git",
      "install",
    ]);
    expect(params.get("git")).toBe(String(RUN_DEFAULTS.git));
  });

  it('writes no addons as "none", like the CLI', () => {
    expect(searchParamsFromConfig({ ...SHOP, addons: [] }).get("addons")).toBe("none");
  });

  it("refuses a config the CLI would reject", () => {
    expect(() => searchParamsFromConfig({ ...SHOP, layout: "single", backend: "nestjs" })).toThrow();
  });
});

describe("configFromSearchParams", () => {
  it("gives the builder's defaults for an empty query", () => {
    expect(parse("")).toEqual({ config: DEFAULT_CONFIG, run: RUN_DEFAULTS, ignored: [] });
  });

  it("reads back what searchParamsFromConfig wrote", () => {
    const run = { git: false, install: true };
    expect(configFromSearchParams(searchParamsFromConfig(SHOP, run))).toEqual({ config: SHOP, run, ignored: [] });
  });

  it("fills options the link leaves out with defaults, silently", () => {
    expect(parse("name=shop&backend=hono")).toEqual({
      config: { ...DEFAULT_CONFIG, name: "shop", backend: "hono" },
      run: RUN_DEFAULTS,
      ignored: [],
    });
  });

  it("ignores keys it doesn't know (tracking parameters), silently", () => {
    expect(parse(`${fullQuery({})}&utm_source=x&ref=y&DB=none`).ignored).toEqual([]);
  });

  it.each([
    ["db", "mysql"],
    ["layout", ""],
    ["pm", "yarn"],
    ["addons", "docker,cobol"],
    ["addons", "docker,docker"],
    ["git", "yes"],
    ["install", "1"],
  ])("uses the default for %s=%j and says so, keeping the other options", (key, value) => {
    const result = parse(fullQuery({ [key]: value }));
    expect(result.ignored).toHaveLength(1);
    expect(result.ignored[0]).toMatch(new RegExp(`^${key}: `));
    const expected = configFromSearchParams(searchParamsFromConfig(SHOP));
    const field = { db: "database", pm: "packageManager" }[key] ?? key;
    if (key === "git" || key === "install") {
      expect(result.run[key]).toBe(RUN_DEFAULTS[key]);
      expect(result.config).toEqual(SHOP);
    } else {
      expect(result.config).toEqual({
        ...expected.config,
        [field]: (DEFAULT_CONFIG as Record<string, unknown>)[field],
      });
    }
  });

  it("uses the default name for an invalid one and says so", () => {
    const result = parse(fullQuery({ name: "../etc" }));
    expect(result.config).toEqual({ ...SHOP, name: DEFAULT_PROJECT_NAME });
    expect(result.ignored).toEqual([expect.stringMatching(/^name: /)]);
  });

  it("treats a repeated key as ambiguous: default and reported", () => {
    const result = parse(`${fullQuery({})}&layout=single`);
    expect(result.config.layout).toBe(DEFAULT_CONFIG.layout);
    expect(result.ignored).toEqual([expect.stringMatching(/^layout: .*twice/)]);
  });

  it("reconciles options that break a rule together like a click would: the later one moves, and says why", () => {
    const result = parse(fullQuery({ layout: "single", backend: "nestjs" }));
    expect(result.config).toEqual({ ...SHOP, layout: "single", backend: "next" });
    expect(result.ignored).toEqual([expect.stringMatching(/^backend: .*turborepo/)]);
  });

  it("drops auth when the link asks for no database", () => {
    const result = parse(fullQuery({ db: "none", auth: "better-auth" }));
    expect(result.config).toEqual({ ...SHOP, database: "none", auth: "none" });
    expect(result.ignored).toEqual([expect.stringMatching(/^auth: .*database/)]);
  });

  it("picks a layout that fits a backend the link gives without one, silently", () => {
    expect(parse("backend=nestjs")).toEqual({
      config: { ...DEFAULT_CONFIG, layout: "turborepo", backend: "nestjs" },
      run: RUN_DEFAULTS,
      ignored: [],
    });
  });

  it("quotes and shortens what it reports, so a crafted link can't fill the notice", () => {
    const result = parse(fullQuery({ db: `${"x".repeat(5000)}\n<script>` }));
    expect(result.ignored).toHaveLength(1);
    expect(result.ignored[0]?.length).toBeLessThan(200);
    expect(result.ignored[0]).not.toMatch(/[\n<]/);
  });

  it("always gives a config the CLI accepts and a command without shell metacharacters", () => {
    const result = parse("name=a;rm%20-rf&layout=$(x)&addons=`id`&pm=pnpm|sh");
    expect(projectConfigSchema.safeParse(result.config).success).toBe(true);
    expect(buildCreateCommand(result.config, result.run)).toMatch(/^[\w@/ ,.=-]+$/);
  });
});
