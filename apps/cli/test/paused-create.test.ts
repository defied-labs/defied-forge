import { existsSync, mkdtempSync, readdirSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { pausedCreate } from "./paused-create.js";

let cwd = "";
beforeEach(() => {
  cwd = mkdtempSync(join(tmpdir(), "defied-paused-"));
});
afterEach(async () => {
  await rm(cwd, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

describe("pausedCreate", () => {
  it("stops the built CLI mid-write: some files in the staging folder, the target claimed but empty", async () => {
    const { child, staging, exited } = await pausedCreate(cwd, "shop", "--no-git");
    try {
      const files = readdirSync(staging, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile());
      expect(files).toHaveLength(3);
      expect(readdirSync(join(cwd, "shop"))).toEqual([]);
      expect(child.exitCode).toBeNull();
    } finally {
      child.kill("SIGKILL");
    }
    await exited;
    // Killed outright, so nothing cleaned up: what a signal test has to see gone.
    expect(existsSync(staging)).toBe(true);
  });

  it("goes on after the pause when nothing ends it: the project is written", async () => {
    const { staging, exited } = await pausedCreate(cwd, "shop", "--no-git");
    const { code, output } = await exited;
    expect(code, output).toBe(0);
    expect(existsSync(staging)).toBe(false);
    expect(existsSync(join(cwd, "shop", "package.json"))).toBe(true);
  });

  it("says why when the CLI ends before it writes anything", async () => {
    await expect(pausedCreate(cwd, "shop", "--backend", "nope")).rejects.toThrow(/ended \(\d+\)[\s\S]*nope/);
  });
});
