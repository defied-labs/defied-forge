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
    env: userEnv(),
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

/** Output of the wizard, ready for keys: its key hints are on screen. */
async function atFirstStep(): Promise<Session> {
  session = start();
  await waitFor(session, "cancel");
  return session;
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
    current.pty.write(ENTER); // Layout: Single app
    await waitFor(current, "2/10");
    const before = current.output().length;
    current.pty.write(LEFT);
    await waitFor(current, "(previous)");
    expect(current.output().slice(before)).toContain("1/10 · Layout");
    current.pty.write(ESC);
    await expectCancelled(current);
  }, 30_000);

  it("Ctrl+C after answering a step still writes nothing", async () => {
    const current = await atFirstStep();
    const before = current.output().length;
    current.pty.write(ENTER);
    // The next step renders (the screen changes) before Ctrl+C.
    const deadline = Date.now() + 10_000;
    while (current.output().length === before && Date.now() < deadline)
      await new Promise((resolve) => setTimeout(resolve, 50));
    current.pty.write(CTRL_C);
    await expectCancelled(current);
  }, 30_000);

  it("the UI library step picks shadcn/ui with the arrow keys and writes it to forge.json", async () => {
    // Every other answer comes from flags, so the wizard asks only the UI library.
    const flags = ["--layout", "single", "--backend", "next", "--db", "none", "--auth", "none", "--addons", "none"];
    session = start([...flags, "--lint", "none", "--pm", "pnpm", "--no-git", "--no-install"]);
    const current = session;
    await waitFor(current, "UI library");
    current.pty.write(DOWN);
    // Enter only once the selection has moved: sent together, Ink can read both keys as one chunk and drop the Enter.
    await waitFor(current, "❯ shadcn/ui");
    current.pty.write(ENTER);
    await waitFor(current, "Your project");
    expect(current.output()).toContain("shadcn/ui");
    current.pty.write("y");
    const code = await current.exited;
    expect(code, current.output()).toBe(0);
    const forgeJson = JSON.parse(readFileSync(join(current.cwd, "app", "forge.json"), "utf8"));
    expect(forgeJson.ui).toBe("shadcn");
    expect(readdirSync(join(current.cwd, "app", "src", "components", "ui"))).toContain("button.tsx");
  }, 60_000);
});
