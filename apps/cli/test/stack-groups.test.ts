import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const VITEST = fileURLToPath(new URL("../node_modules/vitest/vitest.mjs", import.meta.url));
const ENTRY = "test/build.e2e.test.ts";
/** The two stacks CI builds, and the only tests each may leave out. A test for other stacks only goes in both lists. */
const STACKS = [
  {
    flags: "",
    skips: [
      "the <backend> server in apps/api reports itself (and the shared database) healthy",
      "the API server outside production answers on localhost and 127.0.0.1, and not on this machine's network address",
      "in production with no API_PORT the API server takes the PORT its host injects",
      "the web app reaches the API server (API_URL) and shows it up on the home page",
    ],
  },
  {
    flags: "--layout turborepo --backend nestjs --pm npm",
    skips: [
      "is every feature the tests below check: Postgres, auth, Biome, all addons, git",
      "pnpm resolves no version younger than this repo's minimumReleaseAge, except our own scope",
      "the <backend> API inside the web app answers GET /api/health",
    ],
  },
];

/** The tests build.e2e registers for a stack, by title, without running them (a static parse would miss the groups). */
function registeredTests(flags: string): string[] {
  const inherited = Object.entries(process.env).filter(([key]) => !/^(VITEST|FORGE_)/.test(key));
  const listed = spawnSync(
    process.execPath,
    [VITEST, "list", "--no-static-parse", "--json", "--config", "vitest.build.config.ts", ENTRY],
    { cwd: ROOT, encoding: "utf8", env: { ...Object.fromEntries(inherited), FORGE_BUILD_ARGS: flags } },
  );
  expect(listed.status, listed.stderr).toBe(0);
  return (JSON.parse(listed.stdout) as { name: string }[]).map(({ name }) => name.split(" > ").at(-1) ?? "");
}

/** Titles, as written, of every test in the entry and its groups: `it`, `test`, and wrappers named like `authIt`. */
function writtenTests(): string[] {
  const groups = readdirSync(new URL("stack/", import.meta.url)).map((file) => `test/stack/${file}`);
  return [ENTRY, ...groups].flatMap((file) => {
    const source = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
    const calls = source.match(/^\s*(it|test|\w+It)[.(]/gm) ?? [];
    const titles = [...source.matchAll(/^\s*(?:it|test|\w+It)(?:\.\w+\(.*?\))?\(\s*(["`])(.*?)\1/gm)];
    expect(titles, `${file}: a test whose title this test can't read`).toHaveLength(calls.length);
    return titles.map((match) => match[2] ?? "");
  });
}

/** Whether `title`, with any `${...}` in it filled in, is `name`. */
function isTitleOf(title: string, name: string): boolean {
  const literal = title.split(/\$\{.*?\}/).map((part) => part.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&"));
  return new RegExp(`^${literal.join(".+")}$`).test(name);
}

// The groups are functions in test/stack/: one that build.e2e stopped calling would vanish, and CI would stay green.
describe("build.e2e's groups", () => {
  it.each(STACKS)(
    "register every test written in test/stack, once: $flags",
    ({ flags, skips }) => {
      const names = registeredTests(flags);
      expect(names).toHaveLength(new Set(names).size);
      const missing = writtenTests().filter((title) => !names.some((name) => isTitleOf(title, name)));
      const readable = missing.map((title) => title.replace(/\$\{config\.(\w+)\}/g, "<$1>"));
      expect(readable.sort()).toEqual([...skips].sort());
    },
    60_000,
  );
});
