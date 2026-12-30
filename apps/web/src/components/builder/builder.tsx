"use client";

import {
  ADDONS,
  type Addon,
  availableChoices,
  buildCreateCommand,
  COMPATIBILITY_RULES,
  configFromSearchParams,
  DEFAULTS,
  labelFor,
  type ProjectConfig,
  projectNameSchema,
  RUN_DEFAULTS,
  RUN_STEPS,
  type RunOptions,
  reconcileConfig,
  STEPS,
  type StepDefinition,
  searchParamsFromConfig,
  summarize,
  summarizeRun,
} from "@defied-forge/stack-config";
import { Copy } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { CommandBox } from "@/components/site/command-box";
import {
  Button,
  ButtonIcon,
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
  toast,
} from "@/components/ui";

export const INITIAL_CONFIG: ProjectConfig = {
  name: "my-app",
  ...DEFAULTS,
  addons: [...DEFAULTS.addons],
};

const OPTION_CARD =
  "items-start rounded-prism-lg border border-prism-border p-3 transition-colors hover:bg-prism-bg-subtle has-[:checked]:border-prism-primary has-[:checked]:bg-prism-bg-subtle has-[:checked]:border-prism-link has-[:checked]:ring-1 has-[:checked]:ring-prism-link has-[:checked]:bg-prism-bg-subtle has-[:focus-visible]:outline-2   has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-prism-ring";

/** Stack configurator: same rules as the CLI, outputs a copyable non-interactive command. */
export function Builder() {
  const params = useSearchParams();
  const query = params.toString();
  const seenQuery = useRef(query);
  // Queries this form wrote and hasn't seen come back yet: they are not news.
  const ownQueries = useRef<string[]>([]);
  const [initial] = useState(() => configFromSearchParams(params));
  const [config, setConfig] = useState<ProjectConfig>(initial.config);
  const [run, setRun] = useState<RunOptions>(initial.run);
  const [nameInput, setNameInput] = useState(initial.config.name);
  const [ignored, setIgnored] = useState(initial.ignored);

  const nameResult = projectNameSchema.safeParse(nameInput);
  const nameError = nameResult.success ? null : (nameResult.error.issues[0]?.message ?? "Invalid name.");

  const [notice, setNotice] = useState("");
  const [noticeField, setNoticeField] = useState<keyof ProjectConfig | null>(null);

  const replaceUrl = (nextConfig: ProjectConfig, nextRun: RunOptions, name = nameInput) => {
    if (!projectNameSchema.safeParse(name).success) return;
    writeQuery(searchParamsFromConfig(nextConfig, nextRun).toString());
  };

  // The history API, which Next follows: router.replace would ask the server for this page at every key typed.
  const writeQuery = (next: string) => {
    if (next === new URLSearchParams(window.location.search).toString()) return;
    ownQueries.current.push(next);
    window.history.replaceState(null, "", next ? `/new?${next}` : "/new");
  };

  // The URL changed from outside the form (the header's "Builder" link on this page): show what it says.
  useEffect(() => {
    if (query === seenQuery.current) return;
    seenQuery.current = query;
    const own = ownQueries.current.indexOf(query);
    ownQueries.current = ownQueries.current.slice(own + 1);
    if (own !== -1) return;
    const linked = configFromSearchParams(new URLSearchParams(query));
    setConfig(linked.config);
    setRun(linked.run);
    setNameInput(linked.config.name);
    setIgnored(linked.ignored);
    setNotice("");
    setNoticeField(null);
  }, [query]);

  const update = (field: keyof ProjectConfig, value: unknown) => {
    const requested = { ...config, [field]: value } as ProjectConfig;
    const next = reconcileConfig(requested);
    setConfig(next);
    replaceUrl(next, run);
    // A click must never silently change another answer: say what moved and why.
    setNotice(describeAdjustments(requested, next));
    setNoticeField(field);
  };

  const onName = (value: string) => {
    setNameInput(value);
    const parsed = projectNameSchema.safeParse(value);
    if (parsed.success) {
      const next = { ...config, name: parsed.data };
      setConfig(next);
      replaceUrl(next, run, parsed.data);
    }
  };

  const onRunChange = (next: RunOptions) => {
    setRun(next);
    replaceUrl(config, next);
  };

  const reset = () => {
    setConfig(INITIAL_CONFIG);
    setRun(RUN_DEFAULTS);
    setNameInput(INITIAL_CONFIG.name);
    setIgnored([]);
    setNotice("Options reset to the defaults.");
    setNoticeField(null);
    writeQuery("");
  };

  const copy = async (text: string, item: "command" | "link") => {
    try {
      await navigator.clipboard.writeText(text);
      toast({ status: "success", title: item === "link" ? "Link copied" : "Command copied" });
    } catch {
      toast({
        status: "danger",
        title: "Couldn't copy",
        description: `Select the ${item} and copy it manually.`,
      });
    }
  };

  const copyLink = async () => {
    const query = searchParamsFromConfig(config, run);
    await copy(`${window.location.origin}/new?${query}`, "link");
  };

  const command = useMemo(() => (nameError ? null : buildCreateCommand(config, run)), [config, run, nameError]);

  return (
    // minmax(0, …): grid items default to min-width:auto, which let a long command widen the page on mobile.
    <div className="grid grid-cols-[minmax(0,1fr)] gap-10 lg:grid-cols-[minmax(0,1fr)_24rem]">
      {ignored.length > 0 ? (
        <ul className="col-span-full rounded-prism-lg border border-prism-warning-fg/30 bg-prism-warning-bg p-4 text-prism-sm text-prism-fg">
          {ignored.map((message) => (
            <li key={message}>{message}</li>
          ))}
        </ul>
      ) : null}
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
            <FieldDescription>Also the folder name. Lowercase, digits, . _ -</FieldDescription>
          )}
        </Field>

        {STEPS.map((step) =>
          step.multiple ? (
            <AddonsStep
              key={step.field}
              step={step}
              value={config.addons}
              onChange={(addons) => update("addons", addons)}
              notice={noticeField === step.field ? notice : ""}
            />
          ) : (
            <ChoiceStep
              key={step.field}
              step={step}
              config={config}
              onChange={(value) => update(step.field, value)}
              notice={noticeField === step.field ? notice : ""}
            />
          ),
        )}

        <RunStep value={run} onChange={onRunChange} />
      </form>

      <aside className="min-w-0 lg:sticky lg:top-24 lg:self-start" aria-label="Result">
        <Card variant="outlined">
          <CardHeader>
            <CardTitle level={2}>Your command</CardTitle>
            <CardDescription>
              Runs without prompts and generates the whole project, with forge.json recording the stack.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-5">
            {command ? (
              <CommandBox command={command} label="Generated command" wrap />
            ) : (
              <p className="text-prism-sm text-prism-danger-fg">Fix the project name to get a command.</p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={() => void copyLink()} disabled={!command}>
                Copy link
              </Button>
              <Button variant="ghost" size="sm" onClick={reset}>
                Reset
              </Button>
            </div>
            {/* Always rendered so screen readers announce changes (live regions inserted pre-filled often stay silent). */}
            <p role="status" aria-live="polite" className="sr-only">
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
      {command ? (
        <fieldset
          aria-label="Quick command"
          data-bottom-bar
          className="fixed inset-x-0 bottom-0 z-50 m-0 flex min-w-0 items-center gap-3 border-x-0 border-b-0 border-t border-prism-border bg-prism-bg p-3 shadow-prism-lg lg:hidden"
        >
          <code className="min-w-0 flex-1 truncate font-prism-mono text-prism-xs text-prism-fg">{command}</code>
          <Button size="sm" onClick={() => void copy(command, "command")} aria-label="Copy command">
            <ButtonIcon className="flex items-center">
              <Copy />
            </ButtonIcon>
            Copy
          </Button>
        </fieldset>
      ) : null}
    </div>
  );
}

function ChoiceStep({
  step,
  config,
  onChange,
  notice,
}: Readonly<{
  step: StepDefinition;
  config: ProjectConfig;
  onChange: (value: string) => void;
  notice: string;
}>) {
  const labelId = useId();
  const earlier = Object.fromEntries(STEPS.slice(0, STEPS.indexOf(step)).map((s) => [s.field, config[s.field]]));
  const allowed = new Set(availableChoices(step, earlier).map((choice) => choice.value));
  const hidden = step.choices.filter((choice) => !allowed.has(choice.value));

  return (
    <fieldset className="flex flex-col gap-3">
      <legend id={labelId} className="mb-1 font-prism-medium text-prism-fg">
        {step.title} <span className="font-normal text-prism-muted-fg">· {step.description}</span>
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
            <Radio key={choice.value} value={choice.value} labelClassName={OPTION_CARD}>
              <span className="flex flex-col">
                <span className="text-prism-fg">{choice.label}</span>
                <span className="text-prism-sm text-prism-muted-fg">{choice.hint}</span>
              </span>
            </Radio>
          ))}
      </RadioGroup>
      {hidden.length > 0 ? (
        <p className="text-prism-xs text-prism-muted-fg">
          Not available with your earlier choices: {hidden.map((choice) => choice.label).join(", ")}.
        </p>
      ) : null}
      {notice ? (
        <p aria-hidden="true" className="text-prism-sm text-prism-warning-fg">
          {notice}
        </p>
      ) : null}
    </fieldset>
  );
}

function AddonsStep({
  step,
  value,
  onChange,
  notice,
}: Readonly<{
  step: StepDefinition;
  value: readonly Addon[];
  onChange: (addons: Addon[]) => void;
  notice: string;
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
        {step.title} <span className="font-normal text-prism-muted-fg">· pick any</span>
      </legend>
      <div className="grid gap-2 sm:grid-cols-3">
        {step.choices.map((choice) => (
          <Checkbox
            key={choice.value}
            checked={value.includes(choice.value as Addon)}
            onCheckedChange={(checked) => toggle(choice.value as Addon, checked)}
            labelClassName={OPTION_CARD}
          >
            <span className="flex flex-col">
              <span className="text-prism-fg">{choice.label}</span>
              <span className="text-prism-sm text-prism-muted-fg">{choice.hint}</span>
            </span>
          </Checkbox>
        ))}
      </div>
      {notice ? (
        <p aria-hidden="true" className="text-prism-sm text-prism-warning-fg">
          {notice}
        </p>
      ) : null}
    </fieldset>
  );
}

/** Git and install: run options, not stack options. Only non-default choices add a flag. */
function RunStep({ value, onChange }: Readonly<{ value: RunOptions; onChange: (run: RunOptions) => void }>) {
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="mb-1 font-prism-medium text-prism-fg">
        After creating <span className="font-normal text-prism-muted-fg">· not saved in forge.json</span>
      </legend>
      <div className="grid gap-2 sm:grid-cols-2">
        {RUN_STEPS.map((step) => (
          <Checkbox
            key={step.option}
            checked={value[step.option]}
            onCheckedChange={(checked) => onChange({ ...value, [step.option]: checked })}
            labelClassName={OPTION_CARD}
          >
            <span className="flex flex-col">
              <span className="text-prism-fg">{step.label}</span>
              <span className="text-prism-sm text-prism-muted-fg">{step.description}</span>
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
export function describeAdjustments(requested: ProjectConfig, next: ProjectConfig): string {
  return STEPS.filter((step) => !step.multiple && requested[step.field] !== next[step.field])
    .map((step) => {
      const reason = COMPATIBILITY_RULES.find(
        (rule) => rule.involves.includes(step.field) && rule.violatedBy(requested),
      );
      const label = labelFor(step.field, next[step.field] as string);
      return `${step.title} switched to ${label}${reason ? `: ${reason.message}` : "."}`;
    })
    .join(" ");
}
