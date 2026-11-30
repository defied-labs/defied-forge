"use client";

import {
  ADDONS,
  type Addon,
  COMPATIBILITY_RULES,
  DEFAULTS,
  labelFor,
  type ProjectConfig,
  RUN_DEFAULTS,
  RUN_STEPS,
  type RunOptions,
  STEPS,
  type StepDefinition,
  availableChoices,
  buildCreateCommand,
  projectNameSchema,
  reconcileConfig,
  summarize,
  summarizeRun,
} from "@defied-forge/stack-config";
import { useId, useMemo, useState } from "react";
import { CommandBox } from "@/components/site/command-box";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Checkbox,
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
  Input,
  Radio,
  RadioGroup,
} from "@/components/ui";

export const INITIAL_CONFIG: ProjectConfig = {
  name: "my-app",
  ...DEFAULTS,
  addons: [...DEFAULTS.addons],
};

/** Stack configurator: same rules as the CLI, outputs a copyable non-interactive command. */
export function Builder() {
  const [config, setConfig] = useState<ProjectConfig>(INITIAL_CONFIG);
  const [run, setRun] = useState<RunOptions>(RUN_DEFAULTS);
  const [nameInput, setNameInput] = useState(INITIAL_CONFIG.name);

  const nameResult = projectNameSchema.safeParse(nameInput);
  const nameError = nameResult.success
    ? null
    : (nameResult.error.issues[0]?.message ?? "Invalid name.");

  const [notice, setNotice] = useState("");

  const update = (field: keyof ProjectConfig, value: unknown) => {
    const requested = { ...config, [field]: value } as ProjectConfig;
    const next = reconcileConfig(requested);
    setConfig(next);
    // A click must never silently change another answer: say what moved and why.
    setNotice(describeAdjustments(requested, next));
  };

  const onName = (value: string) => {
    setNameInput(value);
    const parsed = projectNameSchema.safeParse(value);
    if (parsed.success)
      setConfig((previous) => ({ ...previous, name: parsed.data }));
  };

  const command = useMemo(
    () => (nameError ? null : buildCreateCommand(config, run)),
    [config, run, nameError],
  );

  return (
    // minmax(0, …): grid items default to min-width:auto, which let a long command widen the page on mobile.
    <div className="grid grid-cols-[minmax(0,1fr)] gap-10 lg:grid-cols-[minmax(0,1fr)_24rem]">
      <form
        className="flex min-w-0 flex-col gap-8"
        onSubmit={(event) => event.preventDefault()}
        aria-label="Stack options"
      >
        <Field invalid={nameError !== null}>
          <FieldLabel>Project name</FieldLabel>
          <Input
            value={nameInput}
            onChange={(event) => onName(event.target.value)}
            spellCheck={false}
            autoComplete="off"
          />
          {nameError ? (
            <FieldError>{nameError}</FieldError>
          ) : (
            <FieldDescription>
              Also the folder name. Lowercase, digits, . _ -
            </FieldDescription>
          )}
        </Field>

        {STEPS.map((step) =>
          step.multiple ? (
            <AddonsStep
              key={step.field}
              step={step}
              value={config.addons}
              onChange={(addons) => update("addons", addons)}
            />
          ) : (
            <ChoiceStep
              key={step.field}
              step={step}
              config={config}
              onChange={(value) => update(step.field, value)}
            />
          ),
        )}

        <RunStep value={run} onChange={setRun} />
      </form>

      <aside
        className="min-w-0 lg:sticky lg:top-24 lg:self-start"
        aria-label="Result"
      >
        <Card variant="outlined">
          <CardHeader>
            <CardTitle level={2}>Your command</CardTitle>
            <CardDescription>
              Runs without prompts. The default stack is generated in full;
              options not generated yet are recorded in forge.json and listed.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-5">
            {command ? (
              <CommandBox command={command} label="Generated command" wrap />
            ) : (
              <p className="text-prism-sm text-prism-danger-fg">
                Fix the project name to get a command.
              </p>
            )}
            {/* Always rendered so screen readers announce changes (live regions inserted pre-filled often stay silent). */}
            <p
              role="status"
              aria-live="polite"
              className="text-prism-sm text-prism-warning-fg empty:hidden"
            >
              {notice}
            </p>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-prism-sm">
              {[
                ...summarize({
                  ...config,
                  name: nameError ? nameInput || "—" : config.name,
                }),
                ...summarizeRun(run),
              ].map((item) => (
                <div key={item.label} className="contents">
                  <dt className="text-prism-muted-fg">{item.label}</dt>
                  <dd className="text-prism-fg">{item.value}</dd>
                </div>
              ))}
            </dl>
          </CardContent>
        </Card>
      </aside>
    </div>
  );
}

function ChoiceStep({
  step,
  config,
  onChange,
}: Readonly<{
  step: StepDefinition;
  config: ProjectConfig;
  onChange: (value: string) => void;
}>) {
  const labelId = useId();
  const earlier = Object.fromEntries(
    STEPS.slice(0, STEPS.indexOf(step)).map((s) => [s.field, config[s.field]]),
  );
  const allowed = new Set(
    availableChoices(step, earlier).map((choice) => choice.value),
  );
  const hidden = step.choices.filter((choice) => !allowed.has(choice.value));

  return (
    <fieldset className="flex flex-col gap-3">
      <legend id={labelId} className="mb-1 font-prism-medium text-prism-fg">
        {step.title}{" "}
        <span className="font-normal text-prism-muted-fg">
          · {step.description}
        </span>
      </legend>
      <RadioGroup
        aria-labelledby={labelId}
        value={config[step.field] as string}
        onValueChange={onChange}
        className="grid gap-2 sm:grid-cols-2"
      >
        {step.choices
          .filter((choice) => allowed.has(choice.value))
          .map((choice) => (
            <Radio
              key={choice.value}
              value={choice.value}
              labelClassName="items-start rounded-prism-lg border border-prism-border p-3 transition-colors hover:border-prism-border-strong has-[:checked]:border-prism-primary has-[:checked]:bg-prism-bg-subtle"
            >
              <span className="flex flex-col">
                <span className="text-prism-fg">{choice.label}</span>
                <span className="text-prism-sm text-prism-muted-fg">
                  {choice.hint}
                </span>
              </span>
            </Radio>
          ))}
      </RadioGroup>
      {hidden.length > 0 ? (
        <p className="text-prism-xs text-prism-muted-fg">
          Not available with your earlier choices:{" "}
          {hidden.map((choice) => choice.label).join(", ")}.
        </p>
      ) : null}
    </fieldset>
  );
}

function AddonsStep({
  step,
  value,
  onChange,
}: Readonly<{
  step: StepDefinition;
  value: readonly Addon[];
  onChange: (addons: Addon[]) => void;
}>) {
  const toggle = (addon: Addon, checked: boolean) => {
    const next = new Set(value);
    if (checked) next.add(addon);
    else next.delete(addon);
    // Keep canonical order so the command is stable regardless of click order.
    onChange(ADDONS.filter((candidate) => next.has(candidate)));
  };

  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="mb-1 font-prism-medium text-prism-fg">
        {step.title}{" "}
        <span className="font-normal text-prism-muted-fg">· pick any</span>
      </legend>
      <div className="grid gap-2 sm:grid-cols-3">
        {step.choices.map((choice) => (
          <Checkbox
            key={choice.value}
            checked={value.includes(choice.value as Addon)}
            onCheckedChange={(checked) =>
              toggle(choice.value as Addon, checked)
            }
            labelClassName="items-start rounded-prism-lg border border-prism-border p-3 transition-colors hover:border-prism-border-strong has-[:checked]:border-prism-primary has-[:checked]:bg-prism-bg-subtle"
          >
            <span className="flex flex-col">
              <span className="text-prism-fg">{choice.label}</span>
              <span className="text-prism-sm text-prism-muted-fg">
                {choice.hint}
              </span>
            </span>
          </Checkbox>
        ))}
      </div>
    </fieldset>
  );
}

/** Git and install: run options, not stack options. Only non-default choices add a flag. */
function RunStep({
  value,
  onChange,
}: Readonly<{ value: RunOptions; onChange: (run: RunOptions) => void }>) {
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="mb-1 font-prism-medium text-prism-fg">
        After creating{" "}
        <span className="font-normal text-prism-muted-fg">
          · not saved in forge.json
        </span>
      </legend>
      <div className="grid gap-2 sm:grid-cols-2">
        {RUN_STEPS.map((step) => (
          <Checkbox
            key={step.option}
            checked={value[step.option]}
            onCheckedChange={(checked) =>
              onChange({ ...value, [step.option]: checked })
            }
            labelClassName="items-start rounded-prism-lg border border-prism-border p-3 transition-colors hover:border-prism-border-strong has-[:checked]:border-prism-primary has-[:checked]:bg-prism-bg-subtle"
          >
            <span className="flex flex-col">
              <span className="text-prism-fg">{step.label}</span>
              <span className="text-prism-sm text-prism-muted-fg">
                {step.description}
              </span>
            </span>
          </Checkbox>
        ))}
      </div>
    </fieldset>
  );
}

/**
 * "Backend switched to Next.js route handlers: NestJS runs as a separate app…"
 * for every field reconcileConfig changed besides the one the user picked.
 */
export function describeAdjustments(
  requested: ProjectConfig,
  next: ProjectConfig,
): string {
  return STEPS.filter(
    (step) => !step.multiple && requested[step.field] !== next[step.field],
  )
    .map((step) => {
      const reason = COMPATIBILITY_RULES.find(
        (rule) =>
          rule.involves.includes(step.field) && rule.violatedBy(requested),
      );
      const label = labelFor(step.field, next[step.field] as string);
      return `${step.title} switched to ${label}${reason ? `: ${reason.message}` : "."}`;
    })
    .join(" ");
}
