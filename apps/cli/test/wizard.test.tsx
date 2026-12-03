import { DefiedProvider } from "@defied-forge/cli-ui";
import type { PartialConfig, PartialRunOptions, ProjectConfig, Result } from "@defied-forge/stack-config";
import { render } from "ink-testing-library";
import { describe, expect, it, vi } from "vitest";
import { type Answers, Wizard } from "../src/wizard/wizard.js";

const ENTER = "\r";
const DOWN = "\u001B[B";
const ESC = "\u001B";
const LEFT = "\u001B[D";

const tick = () => new Promise((resolve) => setTimeout(resolve, 30));

/** Run options decided up front, so tests about the stack steps don't also walk git/install. */
const RUN_DECIDED: PartialRunOptions = { git: true, install: false };

function mount(
  initial: PartialConfig,
  initialRun: PartialRunOptions = RUN_DECIDED,
  checkName?: (name: string) => Promise<string | undefined>,
) {
  const onDone = vi.fn<(result: Result<Answers>) => void>();
  const onCancel = vi.fn();
  const app = render(
    <DefiedProvider theme="dark">
      <Wizard initial={initial} initialRun={initialRun} checkName={checkName} onDone={onDone} onCancel={onCancel} />
    </DefiedProvider>,
  );
  const press = async (...keys: string[]) => {
    for (const key of keys) {
      app.stdin.write(key);
      await tick();
    }
  };
  /** Ink renders at most ~30fps: wait until the next screen is on stdout (and its input handler attached). */
  const waitFor = async (text: string) => {
    await vi.waitFor(() => expect(app.lastFrame()).toContain(text), { timeout: 2000, interval: 10 });
    await tick();
  };
  return { ...app, onDone, onCancel, press, waitFor };
}

describe("Wizard", () => {
  it("reports a taken project folder at the name step, before any other question", async () => {
    const taken = async (name: string) => (name === "shop" ? 'Directory "shop" already exists.' : undefined);
    const wizard = mount({}, RUN_DECIDED, taken);
    await wizard.waitFor("Project name");
    await wizard.press(..."shop", ENTER);
    await wizard.waitFor('Directory "shop" already exists.');
    expect(wizard.lastFrame()).toContain("Project name");
    await wizard.press("2", ENTER);
    await wizard.waitFor("· Layout");
  });

  it("walks every step with real keypresses and returns a valid config", async () => {
    const wizard = mount({ name: "shop" }, {});
    await wizard.waitFor("1/10 · Layout");

    await wizard.press(DOWN, ENTER); // Turborepo
    await wizard.waitFor("2/10 · Backend");
    await wizard.waitFor("✔ Layout Turborepo"); // each answer joins the list above the step
    await wizard.press(DOWN, DOWN, ENTER); // NestJS
    await wizard.waitFor("3/10 · UI library");
    await wizard.press(DOWN, ENTER); // shadcn/ui
    await wizard.waitFor("4/10 · Database");
    await wizard.press(DOWN, DOWN, ENTER); // None
    await wizard.waitFor("5/10 · Authentication");
    expect(wizard.lastFrame()).not.toContain("Better Auth"); // hidden: no database
    await wizard.press(ENTER); // None (only option)
    await wizard.waitFor("6/10 · Addons");
    await wizard.waitFor("Docker is gift-wrapped"); // selected by default: boxed, shipped on Enter
    await wizard.press(ENTER); // keep all
    await wizard.waitFor("7/10 · Linter");
    await wizard.press(DOWN, ENTER); // ESLint + Prettier
    await wizard.waitFor("8/10 · Package manager");
    await wizard.press(DOWN, ENTER); // npm
    await wizard.waitFor("9/10 · Git");
    await wizard.press("n");
    await wizard.waitFor("10/10 · Install");
    await wizard.press("y");
    await wizard.waitFor("Your project");
    await wizard.press("y");

    expect(wizard.onDone).toHaveBeenCalledWith({
      ok: true,
      value: {
        config: {
          name: "shop",
          layout: "turborepo",
          backend: "nestjs",
          ui: "shadcn",
          database: "none",
          auth: "none",
          addons: ["docker", "github-actions", "vitest"],
          lint: "eslint",
          packageManager: "npm",
        },
        run: { git: false, install: true },
      },
    });
    expect(wizard.onCancel).not.toHaveBeenCalled();
  });

  it("asks only what flags left open", async () => {
    const wizard = mount({
      name: "shop",
      layout: "single",
      backend: "next",
      ui: "prism",
      auth: "none",
      addons: [],
      lint: "biome",
    });
    await tick();
    expect(wizard.lastFrame()).toContain("1/2 · Database");
    await wizard.press(ENTER);
    await wizard.waitFor("2/2 · Package manager");
  });

  it("validates the project name before moving on", async () => {
    const wizard = mount({
      layout: "single",
      backend: "next",
      ui: "prism",
      database: "none",
      auth: "none",
      addons: [],
      lint: "biome",
      packageManager: "pnpm",
    });
    await wizard.waitFor("Project name");
    await wizard.press("Bad Name", ENTER);
    await wizard.waitFor("Use lowercase letters");
    expect(wizard.lastFrame()).toContain("Project name");
    expect(wizard.lastFrame()).not.toContain("Your project");
  });

  it('answering "n" at the recap cancels instead of creating', async () => {
    const wizard = mount({
      name: "shop",
      layout: "single",
      backend: "next",
      ui: "prism",
      database: "none",
      auth: "none",
      addons: [],
      lint: "biome",
    });
    await wizard.waitFor("1/1 · Package manager");
    await wizard.press(ENTER);
    await wizard.waitFor("Your project");
    await wizard.press("n");
    expect(wizard.onCancel).toHaveBeenCalledTimes(1);
    expect(wizard.onDone).not.toHaveBeenCalled();
  });

  it("an empty project name falls back to my-app", async () => {
    const wizard = mount({
      layout: "single",
      backend: "next",
      ui: "prism",
      database: "none",
      auth: "none",
      addons: [],
      lint: "biome",
      packageManager: "pnpm",
    });
    await wizard.waitFor("Project name");
    await wizard.press(ENTER);
    await wizard.waitFor("Your project");
    expect(wizard.lastFrame()).toContain("my-app");
  });

  it("asks git and install after the stack; Enter takes the defaults (git yes, install no)", async () => {
    const stack: ProjectConfig = {
      name: "shop",
      layout: "single",
      backend: "next",
      ui: "prism",
      database: "none",
      auth: "none",
      addons: [],
      lint: "none",
      packageManager: "pnpm",
    };
    const wizard = mount(stack, {});
    await wizard.waitFor("1/2 · Git");
    expect(wizard.lastFrame()).toContain("Initialize a git repository?");
    await wizard.press(ENTER);
    await wizard.waitFor("first commit ready"); // yes draws the commit graph before moving on
    await wizard.waitFor("2/2 · Install");
    await wizard.press(ENTER);
    await wizard.waitFor("Your project");
    expect(wizard.lastFrame()).toMatch(/Git\s+Yes/);
    expect(wizard.lastFrame()).toMatch(/Install\s+No/);
    await wizard.press("y");
    expect(wizard.onDone).toHaveBeenCalledWith({
      ok: true,
      value: { config: stack, run: { git: true, install: false } },
    });
  });

  it("asks only the run option no flag decided, and keeps the flag's value", async () => {
    const stack: ProjectConfig = {
      name: "shop",
      layout: "single",
      backend: "next",
      ui: "prism",
      database: "none",
      auth: "none",
      addons: [],
      lint: "biome",
      packageManager: "pnpm",
    };
    const wizard = mount(stack, { git: false });
    await wizard.waitFor("1/1 · Install");
    expect(wizard.lastFrame()).not.toContain("Git");
    await wizard.press("y");
    await wizard.waitFor("Your project");
    await wizard.press("y");
    expect(wizard.onDone).toHaveBeenCalledWith({
      ok: true,
      value: { config: stack, run: { git: false, install: true } },
    });
  });

  it("cancels on escape without producing a config", async () => {
    const wizard = mount({ name: "shop" });
    await tick();
    await wizard.press(ESC);
    await tick();
    expect(wizard.onCancel).toHaveBeenCalled();
    expect(wizard.onDone).not.toHaveBeenCalled();
  });
  describe("going back (←)", () => {
    const open: PartialConfig = {
      name: "shop",
      layout: "single",
      backend: "next",
      ui: "prism",
      addons: [],
      lint: "biome",
      packageManager: "pnpm",
    };

    it("re-asks the previous step, forgets later answers and re-applies compatibility", async () => {
      const wizard = mount(open);
      await wizard.waitFor("1/2 · Database");
      await wizard.press(ENTER); // PostgreSQL
      await wizard.waitFor("2/2 · Authentication");
      expect(wizard.lastFrame()).toContain("Better Auth");

      await wizard.press(LEFT);
      await wizard.waitFor("1/2 · Database");
      expect(wizard.lastFrame()).toMatch(/Postgres \+ Drizzle.*\(previous\)/);
      await wizard.press(DOWN, DOWN, ENTER); // None
      await wizard.waitFor("2/2 · Authentication");
      // No database now: Better Auth is no longer offered.
      expect(wizard.lastFrame()).not.toContain("Better Auth");
      await wizard.press(ENTER);
      await wizard.waitFor("Your project");
      await wizard.press("y");
      expect(wizard.onDone).toHaveBeenCalledWith(
        expect.objectContaining({
          ok: true,
          value: expect.objectContaining({ config: expect.objectContaining({ database: "none", auth: "none" }) }),
        }),
      );
    });

    it("goes back from the recap to the last step", async () => {
      const wizard = mount({ ...open, database: "none" });
      await wizard.waitFor("1/1 · Authentication");
      await wizard.press(ENTER);
      await wizard.waitFor("Your project");
      expect(wizard.lastFrame()).toContain("back");
      await wizard.press(LEFT);
      await wizard.waitFor("1/1 · Authentication");
      expect(wizard.onDone).not.toHaveBeenCalled();
    });

    it("a revisited yes/no step starts from the previous answer", async () => {
      const wizard = mount({ ...open, database: "none", auth: "none" }, {});
      await wizard.waitFor("1/2 · Git");
      await wizard.press("n");
      await wizard.waitFor("2/2 · Install");
      await wizard.press(LEFT);
      await wizard.waitFor("1/2 · Git");
      await wizard.press(ENTER); // the previous "no", not the default "yes"
      await wizard.waitFor("2/2 · Install");
      await wizard.press(ENTER);
      await wizard.waitFor("Your project");
      await wizard.press("y");
      expect(wizard.onDone).toHaveBeenCalledWith(
        expect.objectContaining({ value: expect.objectContaining({ run: { git: false, install: false } }) }),
      );
    });

    it("does nothing on the first step, and offers no back hint there", async () => {
      const wizard = mount(open);
      await wizard.waitFor("1/2 · Database");
      expect(wizard.lastFrame()).not.toContain("back");
      await wizard.press(LEFT);
      await tick();
      expect(wizard.lastFrame()).toContain("1/2 · Database");
      expect(wizard.onCancel).not.toHaveBeenCalled();
    });
  });
});
