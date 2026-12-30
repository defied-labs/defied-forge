import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { localEnvFile } from "../src/writer/local-env.js";
import { writeProject } from "../src/writer/write-project.js";

let cwd: string;
beforeEach(() => {
  cwd = mkdtempSync(join(tmpdir(), "defied-writer-"));
});
afterEach(() => {
  rmSync(cwd, { recursive: true, force: true });
});

describe("writeProject (real filesystem)", () => {
  it("writes every file with its exact contents, creating folders", async () => {
    const tree = new Map([
      ["package.json", '{ "name": "shop" }\n'],
      ["src/app/page.tsx", "export default function Page() {}\n"],
    ]);
    expect(await writeProject(join(cwd, "shop"), tree)).toEqual({ ok: true, value: undefined });
    expect(readFileSync(join(cwd, "shop", "src", "app", "page.tsx"), "utf8")).toBe(
      "export default function Page() {}\n",
    );
    expect(readdirSync(cwd)).toEqual(["shop"]);
  });

  it.skipIf(process.platform === "win32")("creates the private files readable by their owner only", async () => {
    const tree = new Map([
      [".env", "SECRET=x\n"],
      ["apps/api/.env", "SECRET=y\n"],
      ["README.md", "# shop\n"],
    ]);
    const result = await writeProject(join(cwd, "shop"), tree, { privateFiles: new Set([".env", "apps/api/.env"]) });
    expect(result.ok).toBe(true);
    for (const path of [".env", "apps/api/.env"])
      expect(statSync(join(cwd, "shop", path)).mode & 0o777, path).toBe(0o600);
    expect(statSync(join(cwd, "shop", "README.md")).mode & 0o044).not.toBe(0);
  });

  it("refuses an unsafe path before touching the disk", async () => {
    const result = await writeProject(join(cwd, "shop"), new Map([["../escape.txt", "x"]]));
    expect(result.ok).toBe(false);
    expect(readdirSync(cwd)).toEqual([]);
    expect(existsSync(join(cwd, "escape.txt"))).toBe(false);
  });

  it("refuses paths that differ only by case", async () => {
    const result = await writeProject(
      join(cwd, "shop"),
      new Map([
        ["README.md", "a"],
        ["readme.md", "b"],
      ]),
    );
    expect(result.ok).toBe(false);
    expect(readdirSync(cwd)).toEqual([]);
  });

  it("rolls back completely when a write fails halfway (file vs folder clash)", async () => {
    // "a" is written as a file, then "a/b" needs "a" to be a folder: the write fails mid-way.
    const result = await writeProject(
      join(cwd, "shop"),
      new Map([
        ["a", "file"],
        ["a/b", "nested"],
      ]),
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors[0]).toMatch(/^Could not create "shop"|changed while/);
    expect(readdirSync(cwd)).toEqual([]); // no project, no staging folder
  });

  it("keeps a pre-existing empty folder when a write fails", async () => {
    mkdirSync(join(cwd, "shop"));
    const result = await writeProject(
      join(cwd, "shop"),
      new Map([
        ["a", "file"],
        ["a/b", "nested"],
      ]),
    );
    expect(result.ok).toBe(false);
    expect(readdirSync(cwd)).toEqual(["shop"]);
    expect(readdirSync(join(cwd, "shop"))).toEqual([]);
  });
});

describe("localEnvFile", () => {
  // compose reads COMPOSE_PROJECT_NAME from .env: two projects in folders with the same name got the same volumes.
  it("writes a fresh project id for { idPrefix }: the prefix, a dash and 8 hex digits", () => {
    const vars = [
      { key: "COMPOSE_PROJECT_NAME", example: "", description: "d", local: { idPrefix: "my-app" }, localOnly: true },
    ] as const;
    const values = [localEnvFile(vars), localEnvFile(vars)].map(
      (file) => /^COMPOSE_PROJECT_NAME=(.*)$/m.exec(file ?? "")?.[1] ?? "",
    );
    for (const value of values) expect(value).toMatch(/^my-app-[0-9a-f]{8}$/);
    expect(values[0]).not.toBe(values[1]);
  });

  it('writes a random secret for "secret" and the example otherwise', () => {
    const file = localEnvFile([
      { key: "S", example: "", description: "s", local: "secret" },
      { key: "E", example: "plain", description: "e" },
    ]);
    expect(/^S=(.+)$/m.exec(file ?? "")?.[1]).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(file).toMatch(/^E=plain$/m);
  });

  // DATABASE_URL holds the database role's password, which is random: both lines must have the same one.
  it("puts a variable's value where another's says <NAME>, and leaves any other <...> as it is", () => {
    const file = localEnvFile([
      { key: "URL", example: "postgres://app:<PASSWORD>@localhost/<PASSWORD>", description: "u <PASSWORD>" },
      { key: "PASSWORD", example: "", description: "p", local: "secret" },
      { key: "FROM", example: "App <hello@example.com> <OTHER>", description: "f" },
    ]);
    const secret = /^PASSWORD=(.+)$/m.exec(file ?? "")?.[1];
    expect(secret).toHaveLength(43);
    expect(file).toContain(`\nURL=postgres://app:${secret}@localhost/${secret}\n`);
    expect(file).toContain("\nFROM=App <hello@example.com> <OTHER>\n");
    expect(file).toContain("# u <PASSWORD>\n");
  });
});
