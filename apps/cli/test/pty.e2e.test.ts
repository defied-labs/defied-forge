import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { type IPty, spawn } from "@lydell/node-pty";
import { afterEach, describe, expect, it } from "vitest";

/**
 * The interactive wizard in a real pseudo-terminal: raw mode, key sequences and signals as a user's terminal sends
 * them, which ink-testing-library (wizard.test.tsx) can't reproduce. Runs the built CLI (dist/).
 */
const CLI = fileURLToPath(new URL("../dist/index.js", import.meta.url));
const ESC = "\x1b";
const CTRL_C = "\x03";
const ENTER = "\r";
const LEFT = "\x1b[D";
const DOWN = "\x1b[B";

// biome-ignore lint/suspicious/noControlCharactersInRegex: strips terminal escape sequences.
const stripAnsi = (text: string) => text.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07]*\x07|\x1b[()][0-9A-B]/g, "");

/**
 * A user's environment: without what Vitest injects (NODE_ENV=test, VITEST*, Vite's MODE/BASE_URL...) or CI flags,
 * any of which sends the CLI or Ink down the non-interactive path.
 */
function userEnv(): Record<string, string> {
  const injected = /^(VITEST.*|NODE_ENV|MODE|BASE_URL|DEV|PROD|SSR|TEST|CI|CONTINUOUS_INTEGRATION|GITHUB_ACTIONS)$/;
  const entries = Object.entries(process.env).filter(
    (entry): entry is [string, string] => entry[1] !== undefined && !injected.test(entry[0]),
  );
  return { ...Object.fromEntries(entries), FORCE_COLOR: "0" };
}

type Session = { pty: IPty; output: () => string; exited: Promise<number>; cwd: string };

let session: Session | undefined;

function start(flags: readonly string[] = []): Session {
  const cwd = mkdtempSync(join(tmpdir(), "forge-pty-"));
  const pty = spawn(process.execPath, [CLI, "create", "app", ...flags], {
    cwd,
    cols: 120,
    rows: 40,
    // The terminal node-pty emulates. On Windows, Ink's pointer is "❯" only where the environment says Unicode
    // (TERM, WT_SESSION, TERM_PROGRAM...), "> " otherwise: without this, the screen depends on the shell running Vitest.
    env: { ...userEnv(), TERM: "xterm-256color" },
  });
  let output = "";
  pty.onData((data) => {
    output += data;
  });
  const exited = new Promise<number>((resolve) => pty.onExit(({ exitCode }) => resolve(exitCode)));
  return { pty, output: () => stripAnsi(output), exited, cwd };
}

async function waitFor(current: Session, text: string, timeout = 20_000): Promise<void> {
  const deadline = Date.now() + timeout;
  while (!current.output().includes(text)) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for "${text}". Output so far:\n${current.output()}`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

/** The banner's tagline, typed out by its animation: once it is complete, Ink has long since taken the keyboard. */
const TAGLINE = "Build production-ready applications in minutes.";

/**
 * The wizard, ready for keys. Waiting for the first frame is not enough: until Ink puts the terminal in raw mode, the
 * line discipline turns Enter's \r into \n, which Ink doesn't read as Enter (seen on GitHub's runners, not locally).
 */
async function ready(current: Session): Promise<Session> {
  await waitFor(current, TAGLINE);
  await waitFor(current, "cancel");
  return current;
}

async function atFirstStep(): Promise<Session> {
  session = start();
  return ready(session);
}

/**
 * Presses `key` until `text` appears in the output that follows, at most 3 times. A press is repeated only when the
 * screen hasn't moved on in 3 s, so it can't be applied twice; a key lost before raw mode is sent again.
 */
async function press(current: Session, key: string, text: string): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    const before = current.output().length;
    current.pty.write(key);
    const deadline = Date.now() + 3_000;
    while (!current.output().slice(before).includes(text) && Date.now() < deadline)
      await new Promise((resolve) => setTimeout(resolve, 50));
    if (current.output().slice(before).includes(text)) return;
    if (attempt === 3) throw new Error(`"${text}" never appeared after 3 presses. Output so far:\n${current.output()}`);
  }
}

async function expectCancelled(current: Session): Promise<void> {
  const code = await Promise.race([
    current.exited,
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error(`No exit. Output:\n${current.output()}`)), 15_000),
    ),
  ]);
  expect(code, current.output()).toBe(130);
  expect(current.output()).toContain("Nothing was written");
  expect(readdirSync(current.cwd)).toEqual([]);
}

afterEach(() => {
  if (!session) return;
  try {
    session.pty.kill();
  } catch {
    // Already exited.
  }
  rmSync(session.cwd, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  session = undefined;
});

describe("forge create in a real terminal", () => {
  it("Esc at the first step cancels: exit 130, nothing written", async () => {
    const current = await atFirstStep();
    current.pty.write(ESC);
    await expectCancelled(current);
  }, 30_000);

  it("Ctrl+C at the first step cancels: exit 130, nothing written", async () => {
    const current = await atFirstStep();
    current.pty.write(CTRL_C);
    await expectCancelled(current);
  }, 30_000);

  it("← goes back to the previous step, with the earlier choice marked", async () => {
    const current = await atFirstStep();
    await press(current, ENTER, "2/10"); // Layout: Single app
    const before = current.output().length;
    await press(current, LEFT, "(previous)");
    expect(current.output().slice(before)).toContain("1/10 · Layout");
    current.pty.write(ESC);
    await expectCancelled(current);
  }, 30_000);

  it("Ctrl+C after answering a step still writes nothing", async () => {
    const current = await atFirstStep();
    // The next step renders before Ctrl+C.
    await press(current, ENTER, "2/10");
    current.pty.write(CTRL_C);
    await expectCancelled(current);
  }, 30_000);

  it("the UI library step picks shadcn/ui with the arrow keys and writes it to forge.json", async () => {
    // Every other answer comes from flags, so the wizard asks only the UI library.
    const flags = ["--layout", "single", "--backend", "next", "--db", "none", "--auth", "none", "--addons", "none"];
    session = start([...flags, "--lint", "none", "--pm", "pnpm", "--no-git", "--no-install"]);
    const current = await ready(session);
    expect(current.output()).toContain("UI library");
    // One key at a time, each confirmed on screen: sent together, Ink can read them as one chunk and drop the Enter.
    await press(current, DOWN, "❯ shadcn/ui");
    await press(current, ENTER, "Your project");
    expect(current.output()).toContain("shadcn/ui");
    current.pty.write("y");
    const code = await current.exited;
    expect(code, current.output()).toBe(0);
    const forgeJson = JSON.parse(readFileSync(join(current.cwd, "app", "forge.json"), "utf8"));
    expect(forgeJson.ui).toBe("shadcn");
    expect(readdirSync(join(current.cwd, "app", "src", "components", "ui"))).toContain("button.tsx");
  }, 60_000);
});
