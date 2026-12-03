import { describe, expect, it } from "vitest";
import {
  missingRunOptions,
  RUN_DEFAULTS,
  RUN_OPTIONS,
  RUN_STEPS,
  runFlags,
  summarizeRun,
  withRunDefaults,
} from "../src";

describe("run options", () => {
  it("default to git on, install off", () => {
    expect(RUN_DEFAULTS).toEqual({ git: true, install: false });
    expect(Object.isFrozen(RUN_DEFAULTS)).toBe(true);
  });

  it("every option has exactly one step with matching flags", () => {
    expect(RUN_STEPS.map((step) => step.option)).toEqual([...RUN_OPTIONS]);
    for (const step of RUN_STEPS) {
      expect(step.flag).toBe(`--${step.option}`);
      expect(step.negatedFlag).toBe(`--no-${step.option}`);
    }
  });

  it("missingRunOptions lists only what flags did not decide; false counts as decided", () => {
    expect(missingRunOptions({})).toEqual(["git", "install"]);
    expect(missingRunOptions({ git: false })).toEqual(["install"]);
    expect(missingRunOptions({ git: true, install: false })).toEqual([]);
  });

  it("withRunDefaults keeps explicit answers, including false", () => {
    expect(withRunDefaults({})).toEqual(RUN_DEFAULTS);
    expect(withRunDefaults({ git: false })).toEqual({ git: false, install: false });
    expect(withRunDefaults({ install: true })).toEqual({ git: true, install: true });
  });

  it("runFlags emits only non-default choices, so defaults keep commands short", () => {
    expect(runFlags(RUN_DEFAULTS)).toEqual([]);
    expect(runFlags({ git: false, install: true })).toEqual(["--no-git", "--install"]);
  });

  it("summarizeRun gives one recap line per option", () => {
    expect(summarizeRun({ git: true, install: false })).toEqual([
      { label: "Git", value: "Yes" },
      { label: "Install", value: "No" },
    ]);
  });
});
