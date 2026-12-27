import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, win32 } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  childEnv,
  descendantPids,
  disableCurrentFolderLookup,
  parentFromStat,
  parsePs,
  resolveCommand,
  spawnPlan,
} from "../src/spawn.js";

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "defied-spawn-"));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function touch(...segments: string[]): string {
  const path = join(root, ...segments);
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, "", { mode: 0o755 });
  return path;
}

describe("resolveCommand on Windows", () => {
  // Real files behind win32 paths: only Windows can find them (on Linux, win32.join gives "\\tmp\\...").
  it.skipIf(process.platform !== "win32")(
    "searches PATH only: a git.exe in the current folder is never a candidate",
    () => {
      touch("cwd", "git.exe");
      const real = touch("bin", "git.exe");
      const env = { PATH: join(root, "bin"), PATHEXT: ".COM;.EXE;.BAT;.CMD" };
      const previous = process.cwd();
      process.chdir(join(root, "cwd"));
      try {
        expect(resolveCommand("git", env, "win32")).toBe(win32.join(join(root, "bin"), "git.exe"));
        expect(real).toBeTruthy();
      } finally {
        process.chdir(previous);
      }
    },
  );

  it("skips relative PATH entries, which are the current folder again", () => {
    touch("git.exe");
    const previous = process.cwd();
    process.chdir(root);
    try {
      expect(resolveCommand("git", { PATH: ".;bin;", PATHEXT: ".EXE" }, "win32")).toBeUndefined();
    } finally {
      process.chdir(previous);
    }
  });

  it.skipIf(process.platform !== "win32")(
    "follows PATH order, then PATHEXT order inside a directory, and reads keys case-insensitively",
    () => {
      touch("a", "pnpm.cmd");
      touch("a", "pnpm.exe");
      touch("b", "pnpm.com");
      const env = { Path: `"${join(root, "a")}";${join(root, "b")}`, pathext: ".EXE;.CMD" };
      expect(resolveCommand("pnpm", env, "win32")).toBe(win32.join(join(root, "a"), "pnpm.exe"));
      expect(resolveCommand("pnpm", { ...env, pathext: ".CMD;.EXE" }, "win32")).toBe(
        win32.join(join(root, "a"), "pnpm.cmd"),
      );
    },
  );

  it("only starts .com/.exe/.bat/.cmd, whatever PATHEXT lists", () => {
    touch("bin", "git.ps1");
    touch("bin", "git.js");
    expect(resolveCommand("git", { PATH: join(root, "bin"), PATHEXT: ".PS1;.JS" }, "win32")).toBeUndefined();
  });

  it("returns undefined when the command is nowhere on PATH", () => {
    expect(resolveCommand("git", { PATH: root }, "win32")).toBeUndefined();
    expect(resolveCommand("git", {}, "win32")).toBeUndefined();
  });

  it("refuses anything but a bare name", () => {
    expect(() => resolveCommand("./git", {}, "win32")).toThrow(/bare command name/);
    expect(() => resolveCommand("bin\\git", {}, "win32")).toThrow(/bare command name/);
  });
});

describe("resolveCommand on POSIX", () => {
  it.skipIf(process.platform === "win32")("returns the first executable file on PATH, never a relative entry", () => {
    touch("cwd", "git");
    writeFileSync(join(root, "plain"), "", { mode: 0o644 });
    mkdirSync(join(root, "a"));
    writeFileSync(join(root, "a", "git"), "", { mode: 0o644 }); // not executable: skipped
    const real = touch("b", "git");
    const previous = process.cwd();
    process.chdir(join(root, "cwd"));
    try {
      expect(resolveCommand("git", { PATH: `.:${join(root, "a")}:${join(root, "b")}` }, "linux")).toBe(real);
    } finally {
      process.chdir(previous);
    }
  });
});

describe("spawnPlan", () => {
  it("spawns executables directly", () => {
    expect(spawnPlan("C:\\Git\\cmd\\git.exe", ["commit", "--message", "a b"], {}, "win32")).toEqual({
      file: "C:\\Git\\cmd\\git.exe",
      args: ["commit", "--message", "a b"],
      windowsVerbatimArguments: false,
    });
  });

  it("runs a .cmd shim through cmd.exe by absolute path, with the shim path quoted", () => {
    const plan = spawnPlan("C:\\Program Files\\nodejs\\pnpm.cmd", ["install"], { SYSTEMROOT: "D:\\Win" }, "win32");
    expect(plan).toEqual({
      file: "D:\\Win\\System32\\cmd.exe",
      args: ["/d", "/s", "/c", '""C:\\Program Files\\nodejs\\pnpm.cmd" install"'],
      windowsVerbatimArguments: true,
    });
  });

  it("refuses what cmd.exe would re-interpret", () => {
    expect(() => spawnPlan("C:\\bin\\pnpm.cmd", ["a&calc"], {}, "win32")).toThrow(/Refusing/);
    expect(() => spawnPlan("C:\\bin\\pnpm.cmd", ["two words"], {}, "win32")).toThrow(/Refusing/);
    expect(() => spawnPlan("C:\\%TEMP%\\pnpm.cmd", ["install"], {}, "win32")).toThrow(/Refusing/);
    expect(() => spawnPlan('C:\\a"b\\pnpm.cmd', ["install"], {}, "win32")).toThrow(/Refusing/);
  });

  it.skipIf(process.platform !== "win32")("really runs a .cmd shim in a folder with spaces", () => {
    const shim = join(root, "with space", "tool.cmd");
    mkdirSync(join(shim, ".."));
    writeFileSync(shim, "@echo shim:%1\r\n");
    const plan = spawnPlan(shim, ["install"]);
    const result = spawnSync(plan.file, plan.args, {
      encoding: "utf8",
      windowsVerbatimArguments: plan.windowsVerbatimArguments,
    });
    expect(result.stdout.trim()).toBe("shim:install");
  });
});

describe("resolveCommand drops PATH entries a cloned repository controls", () => {
  // Each platform's case runs on that platform: win32 paths only resolve to real files on Windows, and POSIX PATH is
  // ':'-separated, so it can't hold "C:" temp paths.
  const platforms = process.platform === "win32" ? (["win32"] as const) : (["linux"] as const);
  it.each(platforms)("node_modules segments and untrusted folders (%s)", (platform) => {
    const ok = touch("ok", platform === "win32" ? "git.exe" : "git");
    for (const sub of [["node_modules", ".bin"], ["Node_Modules", "x"], ["repo"], ["repo", "tools"]]) {
      touch(...sub, platform === "win32" ? "git.exe" : "git");
    }
    const separator = platform === "win32" ? ";" : ":";
    const PATH = [
      join(root, "node_modules", ".bin"),
      join(root, "Node_Modules", "x"),
      join(root, "repo"),
      join(root, "repo", "tools"),
      join(root, "ok"),
    ].join(separator);
    const env = { PATH, PATHEXT: ".EXE" };
    const found = resolveCommand("git", env, platform, { cwd: join(root, "run"), target: join(root, "repo") });
    expect(found).toBe(platform === "win32" ? win32.join(join(root, "ok"), "git.exe") : ok);
  });

  // pnpm/action-setup puts pnpm in /home/runner/setup-pnpm/node_modules/.bin: a tool's own install, not the run folder's.
  it.each(platforms)("keeps a node_modules/.bin outside the run folder and its parents (%s)", (platform) => {
    const name = platform === "win32" ? "git.exe" : "git";
    touch("work", "node_modules", ".bin", name); // a parent of the repository: npx prepends it
    const tool = touch("setup-pnpm", "node_modules", ".bin", name);
    const separator = platform === "win32" ? ";" : ":";
    const PATH = [join(root, "work", "node_modules", ".bin"), join(root, "setup-pnpm", "node_modules", ".bin")].join(
      separator,
    );
    const runIn = (...folder: string[]) => ({ cwd: join(root, ...folder), target: join(root, ...folder, "app") });
    const found = resolveCommand("git", { PATH, PATHEXT: ".EXE" }, platform, runIn("work", "repo"));
    expect(found).toBe(
      platform === "win32" ? win32.join(join(root, "setup-pnpm", "node_modules", ".bin"), name) : tool,
    );
    // The same tool folder is dropped once it is under the run folder's parent.
    const toolOnly = { PATH: join(root, "setup-pnpm", "node_modules", ".bin"), PATHEXT: ".EXE" };
    const nested = resolveCommand("git", toolOnly, platform, runIn("setup-pnpm", "x"));
    expect(nested).toBeUndefined();
  });

  it.skipIf(process.platform === "win32")("compares folders case-sensitively on POSIX", () => {
    const real = touch("Repo", "git");
    const folders = { cwd: join(root, "repo"), target: join(root, "repo", "app") };
    expect(resolveCommand("git", { PATH: join(root, "Repo") }, "linux", folders)).toBe(real);
  });

  it.skipIf(process.platform !== "win32").each([
    ["the run folder", "REPO", "app"],
    ["the project's folder", "run", "REPO"],
  ])("compares %s case-insensitively on Windows", (_label, cwd, target) => {
    touch("Repo", "git.exe");
    const env = { PATH: join(root, "Repo"), PATHEXT: ".EXE" };
    const folders = { cwd: join(root, cwd), target: join(root, target) };
    expect(resolveCommand("git", env, "win32")).toBeDefined(); // Control: found when nothing is refused.
    expect(resolveCommand("git", env, "win32", folders)).toBeUndefined();
  });
});

describe("disableCurrentFolderLookup", () => {
  it("sets the variable on Windows only", () => {
    const windows: NodeJS.ProcessEnv = {};
    disableCurrentFolderLookup(windows, "win32");
    expect(windows).toEqual({ NoDefaultCurrentDirectoryInExePath: "1" });
    const linux: NodeJS.ProcessEnv = {};
    disableCurrentFolderLookup(linux, "linux");
    expect(linux).toEqual({});
  });

  // What the function relies on: Windows reads the variable from the spawning process's
  // environment at spawn time, so setting it at runtime protects later bare-name spawns.
  it.skipIf(process.platform !== "win32").each([
    ["without it, a bare spawn runs the planted git.exe (control)", false, true],
    ["set at runtime, the planted git.exe never runs", true, false],
  ])("%s", (_label, set, hijacked) => {
    copyFileSync(process.execPath, join(root, "git.exe"));
    writeFileSync(join(root, "rev-parse"), `require("node:fs").writeFileSync("HIJACKED", "");`);
    const script = `${set ? 'process.env.NoDefaultCurrentDirectoryInExePath = "1";' : ""}
      require("node:child_process").spawnSync("git", ["rev-parse"], { cwd: process.cwd() });`;
    const env = Object.fromEntries(
      Object.entries(process.env).filter(([key]) => key.toLowerCase() !== "nodefaultcurrentdirectoryinexepath"),
    );
    spawnSync(process.execPath, ["-e", script], { cwd: root, env });
    expect(existsSync(join(root, "HIJACKED"))).toBe(hijacked);
  });
});

describe("childEnv", () => {
  it("sets NoDefaultCurrentDirectoryInExePath once on Windows, replacing any casing of it", () => {
    const env = childEnv({ PATH: "x", nodefaultcurrentdirectoryinexepath: "", UNSET: undefined }, "win32");
    expect(env).toEqual({ PATH: "x", NoDefaultCurrentDirectoryInExePath: "1" });
  });

  it("leaves POSIX environments alone", () => {
    expect(childEnv({ PATH: "x", UNSET: undefined }, "linux")).toEqual({ PATH: "x" });
  });
});

describe("the process tree", () => {
  it("finds children and grandchildren only, in ps output of any order and padding", () => {
    const rows = parsePs("    0     0\n   30    20\n    1     0\n   20    10\n   10     1\n   21    10\n   40     1\n");
    expect(descendantPids(10, rows)).toEqual([20, 30, 21]);
    expect(descendantPids(40, rows)).toEqual([]);
  });

  it("reads the parent from /proc/<pid>/stat, whatever the process is called", () => {
    expect(parentFromStat("20 (node) S 10 20 1 0 -1")).toBe(10);
    expect(parentFromStat("20 (a) S 99 (b) R 10 20 1 0 -1")).toBe(10);
  });
});
