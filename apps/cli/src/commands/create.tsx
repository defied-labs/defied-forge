import { lstat, mkdir, readdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { ThemeName } from "@defied/prism-tokens";
import {
  Banner,
  DefiedProvider,
  StatusMessage,
  Summary,
  ThemedText,
  detectThemeName,
} from "@defied-forge/cli-ui";
import { Box, type Instance, render, renderToString } from "ink";
import type { ReactNode } from "react";
import {
  FLAG_BY_FIELD,
  type PartialConfig,
  type PartialRunOptions,
  type ProjectConfig,
  type RawFlags,
  type Result,
  finalizeConfig,
  flagConflicts,
  missingFields,
  parseFlags,
  summarize,
  summarizeRun,
  withDefaults,
  withRunDefaults,
} from "@defied-forge/stack-config";
import { TAGLINE, VERSION } from "../meta.js";
import { type Answers, Wizard } from "../wizard/wizard.js";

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

export const CONFIG_FILE = "forge.json";
const DEFAULT_NAME = "my-app";

export const EXIT = { ok: 0, error: 1, cancelled: 130 } as const;

/** `forge create [project-name]`. Returns the process exit code; never throws for user errors. */
export async function runCreate(
  name: string | undefined,
  options: CreateOptions,
  io: Io,
): Promise<number> {
  let theme: ThemeName;
  try {
    theme = detectThemeName(io.env, options.theme);
  } catch (error) {
    io.stderr.write(`${(error as Error).message}\n`);
    return EXIT.error;
  }
  const print = (stream: NodeJS.WriteStream, node: ReactNode) =>
    stream.write(
      `${renderToString(<DefiedProvider theme={theme}>{node}</DefiedProvider>)}\n`,
    );
  const fail = (errors: readonly string[]) => {
    print(io.stderr, <ErrorList errors={errors} />);
    return EXIT.error;
  };

  const parsed = parseFlags(name, options);
  if (!parsed.ok) return fail(parsed.errors);
  const conflicts = flagConflicts(parsed.value);
  if (conflicts.length > 0) return fail(conflicts);

  // The wizard ends on its own recap; every other path prints it below.
  const usesWizard =
    io.interactive && !options.yes && missingFields(parsed.value).length > 0;
  const run: PartialRunOptions = { git: options.git, install: options.install };
  const resolved = await resolveAnswers(parsed.value, run, options, io, theme);
  if (resolved === "cancelled") {
    print(
      io.stderr,
      <ThemedText tone="muted">Cancelled. Nothing was written.</ThemedText>,
    );
    return EXIT.cancelled;
  }
  if (!resolved.ok) return fail(resolved.errors);
  const { config } = resolved.value;

  if (options.dryRun) {
    // Run options are previewed too, but kept apart from config: they never reach forge.json.
    io.stdout.write(`${JSON.stringify({ config, run: resolved.value.run }, null, 2)}\n`);
    return EXIT.ok;
  }

  const target = resolve(io.cwd, config.name);
  const written = await writeConfig(target, config);
  if (!written.ok) return fail(written.errors);

  if (!usesWizard)
    print(
      io.stdout,
      <Summary title="Your project" items={[...summarize(config), ...summarizeRun(resolved.value.run)]} />,
    );
  print(
    io.stdout,
    <Box flexDirection="column">
      <StatusMessage variant="success">
        Wrote {`${config.name}/${CONFIG_FILE}`}
      </StatusMessage>
      <ThemedText tone="muted">
        Project generation, git and install are not implemented yet.
      </ThemedText>
    </Box>,
  );
  return EXIT.ok;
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

  if (options.yes)
    return withRun(finalizeConfig(withDefaults({ name: DEFAULT_NAME, ...partial })));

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
    let settled = false;
    const finish = (value: Result<Answers> | "cancelled") => {
      if (settled) return;
      settled = true;
      settle(value);
      setImmediate(() => instance?.unmount());
    };

    instance = render(
      <DefiedProvider theme={theme}>
        <Box flexDirection="column" gap={1}>
          <Banner title="Defied Forge" version={VERSION} tagline={TAGLINE} />
          <Wizard
            initial={initial}
            initialRun={initialRun}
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
      () => finish("cancelled"),
      (error: unknown) =>
        finish({
          ok: false,
          errors: [error instanceof Error ? error.message : String(error)],
        }),
    );
  });
}

/** Creates `target/forge.json`, refusing to touch a directory that already has content. */
async function writeConfig(
  target: string,
  config: ProjectConfig,
): Promise<Result<string>> {
  try {
    const claimed = await claimTarget(target, config.name);
    if (!claimed.ok) return claimed;
    const file = join(target, CONFIG_FILE);
    const body = `${JSON.stringify({ version: 1, generator: `@defied/forge-cli@${VERSION}`, ...config }, null, 2)}\n`;
    await writeFile(file, body, { flag: "wx" });
    return { ok: true, value: file };
  } catch (error) {
    return { ok: false, errors: [describeFsError(error, config.name)] };
  }
}

/**
 * Makes `target` ours: a fresh mkdir (atomic, so nothing can sneak in between
 * check and write), or an existing *real* empty directory. Symlinks and
 * junctions are refused because writing through them escapes cwd/<name>.
 */
async function claimTarget(
  target: string,
  name: string,
): Promise<Result<void>> {
  try {
    await mkdir(target);
    return { ok: true, value: undefined };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  }
  const stats = await lstat(target);
  if (stats.isSymbolicLink()) {
    return {
      ok: false,
      errors: [
        `"${name}" is a symbolic link or junction. Choose another name.`,
      ],
    };
  }
  if (!stats.isDirectory()) {
    return {
      ok: false,
      errors: [
        `"${name}" already exists and is not a directory. Choose another name.`,
      ],
    };
  }
  if ((await readdir(target)).length > 0) {
    return {
      ok: false,
      errors: [
        `Directory "${name}" already exists and is not empty. Choose another name.`,
      ],
    };
  }
  return { ok: true, value: undefined };
}

/** User-facing message for a filesystem failure: the error code, never a stack or absolute path. */
function describeFsError(error: unknown, name: string): string {
  const code = (error as NodeJS.ErrnoException | undefined)?.code;
  switch (code) {
    case "EACCES":
    case "EPERM":
      return `Permission denied while creating "${name}".`;
    case "ENOSPC":
      return `No space left on device while creating "${name}".`;
    case "EEXIST":
      return `"${name}" changed while it was being created. Try again.`;
    default:
      return `Could not create "${name}" (${code ?? "unknown error"}).`;
  }
}

function ErrorList({ errors }: Readonly<{ errors: readonly string[] }>) {
  return (
    <Box flexDirection="column">
      {errors.map((error) => (
        <StatusMessage key={error} variant="error">
          {error}
        </StatusMessage>
      ))}
    </Box>
  );
}
