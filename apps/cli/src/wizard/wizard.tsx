import {
  ConfirmInput,
  GitGraph,
  KeyHints,
  MultiSelect,
  Parcel,
  type Pick,
  PickList,
  Select,
  StatusMessage,
  StepHeader,
  Summary,
  TextInput,
  ThemedText,
} from "@defied-forge/cli-ui";
import {
  availableChoices,
  type ConfigField,
  finalizeConfig,
  labelFor,
  missingFields,
  missingRunOptions,
  type PartialConfig,
  type PartialRunOptions,
  type ProjectConfig,
  projectNameSchema,
  type Result,
  RUN_DEFAULTS,
  RUN_STEPS,
  type RunOption,
  type RunOptions,
  type RunStepDefinition,
  STEPS,
  type StepDefinition,
  summarize,
  summarizeRun,
  withRunDefaults,
} from "@defied-forge/stack-config";
import { Box, useInput } from "ink";
import { useEffect, useMemo, useRef, useState } from "react";

/** What the wizard settles: the stack (written to forge.json) and what to run afterwards (never written). */
export type Answers = Readonly<{ config: ProjectConfig; run: RunOptions }>;

export type WizardProps = Readonly<{
  initial: PartialConfig;
  initialRun?: PartialRunOptions;
  /** Why a (valid) project name can't be used here, e.g. its folder is taken. Asked at the name step. */
  checkName?: (name: string) => Promise<string | undefined>;
  onDone: (result: Result<Answers>) => void;
  onCancel: () => void;
}>;

type Question =
  | Readonly<{ kind: "config"; field: ConfigField | "name" }>
  | Readonly<{ kind: "run"; option: RunOption }>;

type Hint = Readonly<{ keys: string; label: string }>;

const BACK: Hint = { keys: "←", label: "back" };
const CANCEL: Hint = { keys: "esc", label: "cancel" };
const SELECT_HINTS: readonly Hint[] = [
  { keys: "↑↓", label: "move" },
  { keys: "enter", label: "select" },
];
const MULTI_HINTS: readonly Hint[] = [
  { keys: "↑↓", label: "move" },
  { keys: "space", label: "toggle" },
  { keys: "enter", label: "confirm" },
];
const RUN_HINTS: readonly Hint[] = [
  { keys: "y/n", label: "answer" },
  { keys: "enter", label: "default" },
];

/** Key hints for a step: ← only where going back works. */
const hintsFor = (hints: readonly Hint[], canGoBack: boolean): Hint[] => [
  ...hints,
  ...(canGoBack ? [BACK] : []),
  CANCEL,
];

/** Without the answers to `questions` (from the one going back to onwards): later steps are asked again. */
function forget<T extends Record<string, unknown>>(answers: T, keys: readonly string[]): T {
  return Object.fromEntries(Object.entries(answers).filter(([key]) => !keys.includes(key))) as T;
}

const keyOf = (question: Question) => (question.kind === "run" ? question.option : question.field);

/** Asks only for what flags did not already decide (stack first, then run options), then confirms the recap. */
export function Wizard({ initial, initialRun = {}, checkName, onDone, onCancel }: WizardProps) {
  const [questions] = useState<readonly Question[]>(() => [
    ...missingFields(initial).map((field) => ({ kind: "config", field }) as const),
    ...missingRunOptions(initialRun).map((option) => ({ kind: "run", option }) as const),
  ]);
  const [decided, setDecided] = useState<PartialConfig>(initial);
  const [run, setRun] = useState<PartialRunOptions>(initialRun);
  const [index, setIndex] = useState(0);
  // Every answer given so far, kept when going back so revisited steps start from it.
  const [previous, setPrevious] = useState<Readonly<Record<string, unknown>>>({});

  const question = questions[index];
  // ← moves the cursor in the name's text input, so it doesn't go back from there.
  const canGoBack = index > 0 && !(question?.kind === "config" && question.field === "name");

  // Back to the previous question: its answer and every later one are forgotten (compatibility rules depend on
  // earlier answers, so later steps must be asked again), but remembered as the starting point.
  const goBack = () => {
    const target = index - 1;
    const keys = questions.slice(target).map(keyOf);
    setDecided((current) => forget(current, keys));
    setRun((current) => forget(current, keys));
    setIndex(target);
  };

  useInput((_input, key) => {
    if (key.escape) onCancel();
    else if (key.leftArrow && canGoBack) goBack();
  });

  const remember = (key: string, value: unknown) => setPrevious((current) => ({ ...current, [key]: value }));
  const answer = (field: string, value: unknown) => {
    remember(field, value);
    setDecided((current) => ({ ...current, [field]: value }));
    setIndex((current) => current + 1);
  };
  const answerRun = (option: RunOption, value: boolean) => {
    remember(option, value);
    setRun((current) => ({ ...current, [option]: value }));
    setIndex((current) => current + 1);
  };

  if (question === undefined) {
    return (
      <Confirm decided={decided} run={withRunDefaults(run)} canGoBack={canGoBack} onDone={onDone} onCancel={onCancel} />
    );
  }
  const renderStep = (current: Question) =>
    stepFor(current, { index, total: questions.length, canGoBack, decided, previous, checkName, answer, answerRun });

  // What this wizard run has added so far, in the order it was asked.
  const picks = questions.slice(0, index).map((asked): Pick => {
    if (asked.kind === "run") {
      const step = RUN_STEPS.find((candidate) => candidate.option === asked.option) as RunStepDefinition;
      return { label: step.title, value: run[asked.option] ? "Yes" : "No" };
    }
    if (asked.field === "name") return { label: "Name", value: decided.name ?? "" };
    const { field } = asked;
    const step = STEPS.find((candidate) => candidate.field === field) as StepDefinition;
    const raw = decided[field];
    const values = Array.isArray(raw) ? raw : [raw ?? ""];
    return { label: step.title, value: values.map((value) => labelFor(field, value)).join(", ") || "None" };
  });
  return (
    <Box flexDirection="column" gap={1}>
      <PickList items={picks} />
      {renderStep(question)}
    </Box>
  );
}

/** The step for one question. A function of the wizard's state, not a component: steps keep their own keys. */
function stepFor(
  question: Question,
  {
    index,
    total,
    canGoBack,
    decided,
    previous,
    checkName,
    answer,
    answerRun,
  }: Readonly<{
    index: number;
    total: number;
    canGoBack: boolean;
    decided: PartialConfig;
    previous: Readonly<Record<string, unknown>>;
    checkName: WizardProps["checkName"];
    answer: (field: string, value: unknown) => void;
    answerRun: (option: RunOption, value: boolean) => void;
  }>,
) {
  const position = { current: index + 1, total, canGoBack };
  if (question.kind === "run") {
    const step = RUN_STEPS.find((candidate) => candidate.option === question.option) as RunStepDefinition;
    const last = previous[step.option];
    return (
      <RunStep
        key={step.option}
        {...position}
        step={step}
        initial={typeof last === "boolean" ? last : RUN_DEFAULTS[step.option]}
        onSubmit={(value) => answerRun(step.option, value)}
      />
    );
  }
  const { field } = question;
  if (field === "name") {
    return (
      <NameStep
        {...position}
        initial={typeof previous.name === "string" ? previous.name : undefined}
        check={checkName}
        onSubmit={(name) => answer("name", name)}
      />
    );
  }

  const step = STEPS.find((candidate) => candidate.field === field) as StepDefinition;
  return (
    <ChoiceStep
      key={field}
      {...position}
      step={step}
      decided={decided}
      previous={previous[field]}
      onSubmit={(value) => answer(field, value)}
    />
  );
}

/** Yes/no question; Enter takes the default (RUN_DEFAULTS), shown as the capital letter in Y/n or y/N. */
type StepPosition = Readonly<{ current: number; total: number; canGoBack: boolean }>;

function RunStep({
  current,
  total,
  canGoBack,
  step,
  initial,
  onSubmit,
}: StepPosition & Readonly<{ step: RunStepDefinition; initial: boolean; onSubmit: (value: boolean) => void }>) {
  // Saying yes to git draws the first commit before moving on.
  const [committing, setCommitting] = useState(false);
  return (
    <Box flexDirection="column" gap={1}>
      <StepHeader current={current} total={total} title={step.title} description={step.description} />
      <Box>
        <ThemedText tone="text">{step.question} </ThemedText>
        <ConfirmInput
          defaultChoice={initial ? "confirm" : "cancel"}
          isDisabled={committing}
          onConfirm={() => (step.option === "git" ? setCommitting(true) : onSubmit(true))}
          onCancel={() => onSubmit(false)}
        />
      </Box>
      {committing ? <GitGraph branch="main" onDone={() => onSubmit(true)} /> : null}
      <KeyHints hints={hintsFor(RUN_HINTS, canGoBack)} />
    </Box>
  );
}

function NameStep({
  current,
  total,
  initial,
  check,
  onSubmit,
}: StepPosition & Readonly<{ initial?: string; check?: WizardProps["checkName"]; onSubmit: (name: string) => void }>) {
  const [error, setError] = useState<string | null>(null);
  // While the folder check runs the input is disabled: an edit would be lost (the name being checked wins) and every
  // extra Enter would move the wizard forward again, answering the next question with its default. The ref also stops
  // two Enters that arrive before React re-renders with the input disabled.
  const [checking, setChecking] = useState(false);
  const pending = useRef(false);
  const submit = (raw: string) => {
    if (pending.current) return;
    const parsed = projectNameSchema.safeParse(raw.trim() === "" ? "my-app" : raw.trim());
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? "Invalid name.");
    const name = parsed.data;
    const retry = (problem: string) => {
      pending.current = false;
      setChecking(false);
      setError(problem);
    };
    pending.current = true;
    setChecking(true);
    // A taken folder is reported here, not after every other question. Inside then(): a check that throws instead of
    // rejecting is reported the same way, instead of leaving the input disabled.
    Promise.resolve(name)
      .then((checked) => check?.(checked))
      .then(
        (problem) => (problem ? retry(problem) : onSubmit(name)),
        (cause: unknown) =>
          retry(`Couldn't check the folder: ${cause instanceof Error ? cause.message : String(cause)}`),
      );
  };
  return (
    <Box flexDirection="column" gap={1}>
      <StepHeader current={current} total={total} title="Project name" description="Also used as the folder name" />
      <Box>
        <ThemedText tone="accent">{"› "}</ThemedText>
        <TextInput placeholder="my-app" defaultValue={initial} isDisabled={checking} onSubmit={submit} />
      </Box>
      {error ? <StatusMessage variant="error">{error}</StatusMessage> : null}
      <KeyHints hints={[{ keys: "enter", label: "confirm" }]} />
    </Box>
  );
}

type ChoiceStepProps = StepPosition &
  Readonly<{
    step: StepDefinition;
    /** The answer given before going back, if any. */
    previous: unknown;
    decided: PartialConfig;
    onSubmit: (value: string | string[]) => void;
  }>;

function ChoiceStep({ current, total, canGoBack, step, decided, previous, onSubmit }: ChoiceStepProps) {
  // Select's defaultValue would not move the focus and swallows Enter on that same value: the previous single choice
  // is marked instead. MultiSelect starts from the previous selection (still available ones).
  const options = availableChoices(step, decided).map((choice) => ({
    value: choice.value,
    label: `${choice.label}  ${choice.hint}${previous === choice.value ? "  (previous)" : ""}`,
  }));
  const values = options.map((option) => option.value);
  const selected = Array.isArray(previous)
    ? previous.filter((value): value is string => values.includes(value))
    : values;
  // Docker travels as a parcel: wrapped while it is selected, shipped on Enter.
  const [picked, setPicked] = useState<readonly string[]>(selected);
  const [shipping, setShipping] = useState<string[] | null>(null);
  const boxed = step.multiple && picked.includes("docker");
  return (
    <Box flexDirection="column" gap={1}>
      <StepHeader current={current} total={total} title={step.title} description={step.description} />
      {step.multiple ? (
        <MultiSelect
          options={options}
          defaultValue={selected}
          isDisabled={shipping !== null}
          onChange={setPicked}
          onSubmit={(value) => (value.includes("docker") ? setShipping(value) : onSubmit(value))}
        />
      ) : (
        <Select options={options} onChange={onSubmit} />
      )}
      {boxed ? (
        <Parcel
          label={labelFor("addons", "docker")}
          shipping={shipping !== null}
          onShipped={() => onSubmit(shipping ?? [])}
        />
      ) : null}
      <KeyHints hints={hintsFor(step.multiple ? MULTI_HINTS : SELECT_HINTS, canGoBack)} />
    </Box>
  );
}

type ConfirmProps = Readonly<{
  decided: PartialConfig;
  run: RunOptions;
  canGoBack: boolean;
  onDone: WizardProps["onDone"];
  onCancel: () => void;
}>;

function Confirm({ decided, run, canGoBack, onDone, onCancel }: ConfirmProps) {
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
      {canGoBack ? <KeyHints hints={[{ keys: "y/n", label: "answer" }, BACK, CANCEL]} /> : null}
    </Box>
  );
}
