import { describe, expect, it } from "vitest";
import { buildCreateCommand, createArgs, type ProjectConfig, parseFlags, RUN_DEFAULTS } from "../src";

const base: ProjectConfig = {
  name: "shop",
  layout: "turborepo",
  backend: "nestjs",
  ui: "prism",
  database: "sqlite-drizzle",
  auth: "better-auth",
  addons: ["docker", "vitest"],
  lint: "eslint",
  packageManager: "pnpm",
};

describe("buildCreateCommand", () => {
  it("renders every option explicitly with the package manager's runner", () => {
    expect(buildCreateCommand(base)).toBe(
      "pnpm dlx @defied/forge-cli create shop --layout turborepo --backend nestjs --ui prism --db sqlite-drizzle --auth better-auth --addons docker,vitest --lint eslint --pm pnpm",
    );
    expect(buildCreateCommand({ ...base, packageManager: "npm", addons: [] })).toMatch(
      /^npx --yes @defied\/forge-cli create shop .* --addons none --lint eslint --pm npm$/,
    );
    expect(buildCreateCommand({ ...base, packageManager: "bun" })).toMatch(/^bunx @defied\/forge-cli create /);
  });

  it("refuses to build a command for a config the CLI would reject", () => {
    expect(() => buildCreateCommand({ ...base, layout: "single" })).toThrow();
    expect(() => buildCreateCommand({ ...base, name: "../evil" })).toThrow();
  });

  it("round-trips through the CLI's own flag parser", () => {
    const [, name, ...flags] = createArgs(base);
    const raw: Record<string, string> = {};
    for (let i = 0; i < flags.length; i += 2) raw[(flags[i] ?? "").replace(/^--/, "")] = flags[i + 1] ?? "";
    expect(parseFlags(name, raw)).toEqual({ ok: true, value: base });
  });

  it("appends run flags only where they differ from the defaults", () => {
    const command = buildCreateCommand(base);
    expect(buildCreateCommand(base, RUN_DEFAULTS)).toBe(command);
    expect(buildCreateCommand(base, { git: false, install: false })).toBe(`${command} --no-git`);
    expect(buildCreateCommand(base, { git: true, install: true })).toBe(`${command} --install`);
    expect(createArgs(base, { git: false, install: true }).slice(-2)).toEqual(["--no-git", "--install"]);
  });
});
