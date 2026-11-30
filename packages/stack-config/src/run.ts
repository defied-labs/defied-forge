/**
 * Run options: what `forge create` does *after* writing files. Unlike the stack
 * options they are not part of ProjectConfig and never reach forge.json, so
 * regenerating a project from its forge.json never re-runs them.
 *
 * They are asked only when the wizard runs. A command with every stack flag
 * (like the web builder's) never prompts and falls back to RUN_DEFAULTS.
 */

export const RUN_OPTIONS = ["git", "install"] as const;

export type RunOption = (typeof RUN_OPTIONS)[number];
export type RunOptions = Readonly<Record<RunOption, boolean>>;
export type PartialRunOptions = Readonly<Partial<RunOptions>>;

/** `--yes` and fully-flagged commands: deterministic and offline, with a git baseline. */
export const RUN_DEFAULTS: RunOptions = Object.freeze({ git: true, install: false });

export type RunStepDefinition = Readonly<{
  option: RunOption;
  /** Recap label. */
  title: string;
  /** Checkbox and --help text. */
  label: string;
  /** Wizard question, answered yes/no. */
  question: string;
  /** Docs and builder hint. */
  description: string;
  flag: `--${RunOption}`;
  negatedFlag: `--no-${RunOption}`;
}>;

export const RUN_STEPS: readonly RunStepDefinition[] = [
  {
    option: "git",
    title: "Git",
    label: "Initialize a git repository",
    question: "Initialize a git repository?",
    description: 'git init + one commit, "Initial commit from Defied Forge". Skipped inside an existing repository.',
    flag: "--git",
    negatedFlag: "--no-git",
  },
  {
    option: "install",
    title: "Install",
    label: "Install dependencies",
    question: "Install dependencies?",
    description: "Runs the chosen package manager's install. Needs the network and takes a while.",
    flag: "--install",
    negatedFlag: "--no-install",
  },
];

export function missingRunOptions(run: PartialRunOptions): RunOption[] {
  return RUN_OPTIONS.filter((option) => run[option] === undefined);
}

export function withRunDefaults(run: PartialRunOptions): RunOptions {
  return Object.freeze({
    git: run.git ?? RUN_DEFAULTS.git,
    install: run.install ?? RUN_DEFAULTS.install,
  });
}

/** Flags for the options that differ from RUN_DEFAULTS, e.g. ["--no-git", "--install"]. Empty for the defaults. */
export function runFlags(run: RunOptions): string[] {
  return RUN_STEPS.filter((step) => run[step.option] !== RUN_DEFAULTS[step.option]).map((step) =>
    run[step.option] ? step.flag : step.negatedFlag,
  );
}

/** Recap lines appended to the stack summary. */
export function summarizeRun(run: RunOptions): { label: string; value: string }[] {
  return RUN_STEPS.map((step) => ({ label: step.title, value: run[step.option] ? "Yes" : "No" }));
}
