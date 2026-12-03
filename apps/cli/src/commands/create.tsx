import { resolve } from "node:path";
import type { ThemeName } from "@defied/prism-tokens";
import { Banner, DefiedProvider, detectThemeName, Summary, ThemedText } from "@defied-forge/cli-ui";
import {
  FLAG_BY_FIELD,
  finalizeConfig,
  flagConflicts,
  missingFields,
  type PartialConfig,
  type PartialRunOptions,
  type ProjectConfig,
  parseFlags,
  type RawFlags,
  type Result,
  summarize,
  summarizeRun,
  withDefaults,
  withRunDefaults,
} from "@defied-forge/stack-config";
import { Box, type Instance, render, renderToString } from "ink";
import type { ReactNode } from "react";
import { TAGLINE, VERSION } from "../meta.js";
import { type Answers, Wizard } from "../wizard/wizard.js";
import { targetProblem } from "../writer/write-project.js";
import { ErrorList, EXIT, materialize, spinner } from "./materialize.js";

export { EXIT } from "./materialize.js";

export type CreateOptions = RawFlags &
  Readonly<{ yes?: boolean; dryRun?: boolean; theme?: string; git?: boolean; install?: boolean }>;

export type Io = Readonly<{
  cwd: string;
  env: Readonly<Record<string, string | undefined>>;
  stdin: NodeJS.ReadStream;
  stdout: NodeJS.WriteStream;
  stderr: NodeJS.WriteStream;
  /** Both stdin and stdout are terminals, so the wizard can run. */
  interactive: boolean;
}>;

const DEFAULT_NAME = "my-app";

/** `forge create [project-name]`. Returns the process exit code; never throws for user errors. */
export async function runCreate(name: string | undefined, options: CreateOptions, io: Io): Promise<number> {
  let theme: ThemeName;
  try {
    theme = detectThemeName(io.env, options.theme);
  } catch (error) {
    io.stderr.write(`${(error as Error).message}\n`);
    return EXIT.error;
  }
  const print = (stream: NodeJS.WriteStream, node: ReactNode) =>
    stream.write(`${renderToString(<DefiedProvider theme={theme}>{node}</DefiedProvider>)}\n`);
  const fail = (errors: readonly string[]) => {
    print(io.stderr, <ErrorList errors={errors} />);
    return EXIT.error;
  };

  const parsed = parseFlags(name, options);
  if (!parsed.ok) return fail(parsed.errors);
  const conflicts = flagConflicts(parsed.value);
  if (conflicts.length > 0) return fail(conflicts);

  // The wizard ends on its own recap; every other path prints it below.
  const usesWizard = io.interactive && !options.yes && missingFields(parsed.value).length > 0;
  // A name passed on the command line is checked before the first question, not after the last.
  if (usesWizard && parsed.value.name !== undefined) {
    const problem = await targetProblem(resolve(io.cwd, parsed.value.name));
    if (problem) return fail([problem]);
  }
  const run: PartialRunOptions = { git: options.git, install: options.install };
  const resolved = await resolveAnswers(parsed.value, run, options, io, theme);
  if (resolved === "cancelled") {
    print(io.stderr, <ThemedText tone="muted">Cancelled. Nothing was written.</ThemedText>);
    return EXIT.cancelled;
  }
  if (!resolved.ok) return fail(resolved.errors);
  const { config } = resolved.value;

  if (options.dryRun) {
    // Run options are previewed too, but kept apart from config: they never reach forge.json.
    io.stdout.write(`${JSON.stringify({ config, run: resolved.value.run }, null, 2)}\n`);
    return EXIT.ok;
  }

  if (!usesWizard)
    print(
      io.stdout,
      <Summary title="Your project" items={[...summarize(config), ...summarizeRun(resolved.value.run)]} />,
    );
  return materialize(config, resolved.value.run, resolve(io.cwd, config.name), {
    out: (node) => print(io.stdout, node),
    err: (node) => print(io.stderr, node),
    busy: spinner(io.stdout, theme),
  });
}

/** Stack config plus run options. Run options are asked only inside the wizard, never on their own. */
async function resolveAnswers(
  partial: PartialConfig,
  run: PartialRunOptions,
  options: CreateOptions,
  io: Io,
  theme: ThemeName,
): Promise<Result<Answers> | "cancelled"> {
  const withRun = (result: Result<ProjectConfig>): Result<Answers> =>
    result.ok ? { ok: true, value: { config: result.value, run: withRunDefaults(run) } } : result;

  if (options.yes) return withRun(finalizeConfig(withDefaults({ name: DEFAULT_NAME, ...partial })));

  const missing = missingFields(partial);
  if (missing.length === 0) return withRun(finalizeConfig(partial));

  if (!io.interactive) {
    return {
      ok: false,
      errors: [
        `Missing ${missing.map((field) => FLAG_BY_FIELD[field]).join(", ")}.`,
        "Run in an interactive terminal, pass the missing flags, or use --yes to accept defaults.",
      ],
    };
  }
  return runWizard(partial, run, theme, io);
}

function runWizard(
  initial: PartialConfig,
  initialRun: PartialRunOptions,
  theme: ThemeName,
  io: Io,
): Promise<Result<Answers> | "cancelled"> {
  return new Promise((settle) => {
    let instance: Instance | undefined;
    let result: Result<Answers> | "cancelled" | undefined;
    // Settles once Ink has let go of the terminal: the spinners that follow render on the same stdout.
    const finish = (value: Result<Answers> | "cancelled") => {
      if (result !== undefined) return;
      result = value;
      setImmediate(() => instance?.unmount());
    };

    instance = render(
      <DefiedProvider theme={theme}>
        <Box flexDirection="column" gap={1}>
          <Banner title="Defied Forge" version={VERSION} tagline={TAGLINE} animate />
          <Wizard
            initial={initial}
            initialRun={initialRun}
            checkName={(name) => targetProblem(resolve(io.cwd, name))}
            onDone={finish}
            onCancel={() => finish("cancelled")}
          />
        </Box>
      </DefiedProvider>,
      {
        stdin: io.stdin,
        stdout: io.stdout,
        stderr: io.stderr,
        exitOnCtrlC: true,
      },
    );
    instance.waitUntilExit().then(
      () => settle(result ?? "cancelled"),
      (error: unknown) =>
        settle(
          result ?? {
            ok: false,
            errors: [error instanceof Error ? error.message : String(error)],
          },
        ),
    );
  });
}
