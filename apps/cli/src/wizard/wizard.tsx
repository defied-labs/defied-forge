import {
  ConfirmInput,
  KeyHints,
  MultiSelect,
  Select,
  StatusMessage,
  StepHeader,
  Summary,
  TextInput,
  ThemedText,
} from "@defied-forge/cli-ui";
import { Box, useInput } from "ink";
import { useEffect, useMemo, useState } from "react";
import {
  type ConfigField,
  type PartialConfig,
  type PartialRunOptions,
  type ProjectConfig,
  RUN_DEFAULTS,
  RUN_STEPS,
  type Result,
  type RunOption,
  type RunOptions,
  type RunStepDefinition,
  STEPS,
  type StepDefinition,
  availableChoices,
  finalizeConfig,
  missingFields,
  missingRunOptions,
  projectNameSchema,
  summarize,
  summarizeRun,
  withRunDefaults,
} from "@defied-forge/stack-config";

/** What the wizard settles: the stack (written to forge.json) and what to run afterwards (never written). */
export type Answers = Readonly<{ config: ProjectConfig; run: RunOptions }>;

export type WizardProps = Readonly<{
  initial: PartialConfig;
  initialRun?: PartialRunOptions;
  onDone: (result: Result<Answers>) => void;
  onCancel: () => void;
}>;

type Question = Readonly<{ kind: "config"; field: ConfigField | "name" }> | Readonly<{ kind: "run"; option: RunOption }>;

const SELECT_HINTS = [
  { keys: "↑↓", label: "move" },
  { keys: "enter", label: "select" },
  { keys: "esc", label: "cancel" },
] as const;
const MULTI_HINTS = [
  { keys: "↑↓", label: "move" },
  { keys: "space", label: "toggle" },
  { keys: "enter", label: "confirm" },
  { keys: "esc", label: "cancel" },
] as const;

/** Asks only for what flags did not already decide (stack first, then run options), then confirms the recap. */
export function Wizard({ initial, initialRun = {}, onDone, onCancel }: WizardProps) {
  const [questions] = useState<readonly Question[]>(() => [
    ...missingFields(initial).map((field) => ({ kind: "config", field }) as const),
    ...missingRunOptions(initialRun).map((option) => ({ kind: "run", option }) as const),
  ]);
  const [decided, setDecided] = useState<PartialConfig>(initial);
  const [run, setRun] = useState<PartialRunOptions>(initialRun);
  const [index, setIndex] = useState(0);

  useInput((_input, key) => {
    if (key.escape) onCancel();
  });

  const answer = (field: string, value: unknown) => {
    setDecided((previous) => ({ ...previous, [field]: value }));
    setIndex((previous) => previous + 1);
  };
  const answerRun = (option: RunOption, value: boolean) => {
    setRun((previous) => ({ ...previous, [option]: value }));
    setIndex((previous) => previous + 1);
  };

  const question = questions[index];
  if (question === undefined) {
    return <Confirm decided={decided} run={withRunDefaults(run)} onDone={onDone} onCancel={onCancel} />;
  }

  const position = { current: index + 1, total: questions.length };
  if (question.kind === "run") {
    const step = RUN_STEPS.find((candidate) => candidate.option === question.option) as RunStepDefinition;
    return <RunStep key={step.option} {...position} step={step} onSubmit={(value) => answerRun(step.option, value)} />;
  }
  const { field } = question;
  if (field === "name") {
    return <NameStep {...position} onSubmit={(name) => answer("name", name)} />;
  }

  const step = STEPS.find((candidate) => candidate.field === field) as StepDefinition;
  return <ChoiceStep key={field} {...position} step={step} decided={decided} onSubmit={(value) => answer(field, value)} />;
}

/** Yes/no question; Enter takes the default (RUN_DEFAULTS), shown as the capital letter in Y/n or y/N. */
function RunStep({ current, total, step, onSubmit }: Readonly<{ current: number; total: number; step: RunStepDefinition; onSubmit: (value: boolean) => void }>) {
  return (
    <Box flexDirection="column" gap={1}>
      <StepHeader current={current} total={total} title={step.title} description={step.description} />
      <Box>
        <ThemedText tone="text">{step.question} </ThemedText>
        <ConfirmInput
          defaultChoice={RUN_DEFAULTS[step.option] ? "confirm" : "cancel"}
          onConfirm={() => onSubmit(true)}
          onCancel={() => onSubmit(false)}
        />
      </Box>
      <KeyHints hints={[{ keys: "y/n", label: "answer" }, { keys: "enter", label: "default" }, { keys: "esc", label: "cancel" }]} />
    </Box>
  );
}

function NameStep({ current, total, onSubmit }: Readonly<{ current: number; total: number; onSubmit: (name: string) => void }>) {
  const [error, setError] = useState<string | null>(null);
  return (
    <Box flexDirection="column" gap={1}>
      <StepHeader current={current} total={total} title="Project name" description="Also used as the folder name" />
      <Box>
        <ThemedText tone="accent">{"› "}</ThemedText>
        <TextInput
          placeholder="my-app"
          onSubmit={(raw) => {
            const parsed = projectNameSchema.safeParse(raw.trim() === "" ? "my-app" : raw.trim());
            if (parsed.success) onSubmit(parsed.data);
            else setError(parsed.error.issues[0]?.message ?? "Invalid name.");
          }}
        />
      </Box>
      {error ? <StatusMessage variant="error">{error}</StatusMessage> : null}
      <KeyHints hints={[{ keys: "enter", label: "confirm" }]} />
    </Box>
  );
}

type ChoiceStepProps = Readonly<{
  current: number;
  total: number;
  step: StepDefinition;
  decided: PartialConfig;
  onSubmit: (value: string | string[]) => void;
}>;

function ChoiceStep({ current, total, step, decided, onSubmit }: ChoiceStepProps) {
  const options = availableChoices(step, decided).map((choice) => ({ value: choice.value, label: `${choice.label}  ${choice.hint}` }));
  return (
    <Box flexDirection="column" gap={1}>
      <StepHeader current={current} total={total} title={step.title} description={step.description} />
      {step.multiple ? (
        <MultiSelect options={options} defaultValue={options.map((option) => option.value)} onSubmit={onSubmit} />
      ) : (
        <Select options={options} onChange={onSubmit} />
      )}
      <KeyHints hints={step.multiple ? MULTI_HINTS : SELECT_HINTS} />
    </Box>
  );
}

type ConfirmProps = Readonly<{ decided: PartialConfig; run: RunOptions; onDone: WizardProps["onDone"]; onCancel: () => void }>;

function Confirm({ decided, run, onDone, onCancel }: ConfirmProps) {
  // Keyed on the answers, not on the run object (rebuilt on every render).
  const { git, install } = run;
  const result = useMemo<Result<Answers>>(() => {
    const config = finalizeConfig(decided);
    return config.ok ? { ok: true, value: { config: config.value, run: { git, install } } } : config;
  }, [decided, git, install]);
  useEffect(() => {
    // Unreachable when availableChoices is correct; surfaced instead of swallowed if it ever is not.
    if (!result.ok) onDone(result);
  }, [result, onDone]);
  if (!result.ok) return null;
  return (
    <Box flexDirection="column" gap={1}>
      <Summary title="Your project" items={[...summarize(result.value.config), ...summarizeRun(result.value.run)]} />
      <Box>
        <ThemedText tone="text">Create it? </ThemedText>
        <ConfirmInput onConfirm={() => onDone(result)} onCancel={onCancel} />
      </Box>
    </Box>
  );
}
