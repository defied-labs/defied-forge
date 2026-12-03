import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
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
