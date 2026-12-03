import { basename } from "node:path";
import { StatusMessage, ThemedText } from "@defied-forge/cli-ui";
import { describeSelection, GeneratorError, type NextStep } from "@defied-forge/generator";
import type { PackageManager, ProjectConfig, RunOptions } from "@defied-forge/stack-config";
import { generateProject, PACKAGE_MANAGERS } from "@defied-forge/templates";
import { Box } from "ink";
import type { ReactNode } from "react";
import { CONFIG_FILE, forgeJson } from "../forge-json.js";
import { LOCAL_ENV_FILE, localEnvFile } from "../writer/local-env.js";
import { initGit, installDependencies, type StepOutcome } from "../writer/post-steps.js";
import { writeProject } from "../writer/write-project.js";

export const EXIT = { ok: 0, error: 1, cancelled: 130 } as const;

export type Printer = Readonly<{
  out: (node: ReactNode) => void;
  err: (node: ReactNode) => void;
}>;

/**
 * Generates the project for `config` into `target`, then runs the chosen
 * post-steps (install first, so git's first commit includes the lockfile).
 * Returns the exit code: a failed install is an error, a failed git step a warning.
 */
export async function materialize(
  config: ProjectConfig,
  run: RunOptions,
  target: string,
  print: Printer,
): Promise<number> {
  let generated: ReturnType<typeof generateProject>;
  try {
    generated = generateProject(config);
  } catch (error) {
    if (!(error instanceof GeneratorError)) throw error;
    print.err(
      <StatusMessage variant="error">Forge bug: {error.message}. Nothing was written. Please report it.</StatusMessage>,
    );
    return EXIT.error;
  }

  const env = localEnvFile(generated.env);
  const tree = new Map([
    ...generated.tree,
    [CONFIG_FILE, forgeJson(config)],
    ...(env === undefined ? [] : [[`${generated.envDir}${LOCAL_ENV_FILE}`, env] as const]),
  ]);
  const written = await writeProject(target, tree);
  if (!written.ok) {
    print.err(<ErrorList errors={written.errors} />);
    return EXIT.error;
  }

  const folder = basename(target);
  print.out(
    <StatusMessage variant="success">
      Created {folder}/ ({tree.size} files)
    </StatusMessage>,
  );
  if (generated.pending.length > 0) {
    print.out(
      <StatusMessage variant="warning">
        Not generated yet (coming in a later Forge release, recorded in forge.json):{" "}
        {generated.pending.map(describeSelection).join(", ")}.
      </StatusMessage>,
    );
  }

  const install = run.install ? await installDependencies(target, config.packageManager) : undefined;
  if (install) print.out(<Outcome outcome={install} failure="error" />);
  const git = run.git ? await initGit(target) : undefined;
  if (git) print.out(<Outcome outcome={git} failure="warning" />);

  print.out(
    <NextSteps
      folder={folder}
      packageManager={config.packageManager}
      installed={install?.status === "done"}
      moduleSteps={generated.nextSteps}
    />,
  );
  return install?.status === "failed" ? EXIT.error : EXIT.ok;
}

type Line = Readonly<{ text: string; note?: string; command: boolean }>;

function NextSteps({
  folder,
  packageManager,
  installed,
  moduleSteps,
}: Readonly<{ folder: string; packageManager: PackageManager; installed: boolean; moduleSteps: readonly NextStep[] }>) {
  // Quoted when needed, so the line can be pasted into any shell.
  const cd = /^[\w.-]+$/.test(folder) ? folder : JSON.stringify(folder);
  const lines: Line[] = [
    { text: `cd ${cd}`, command: true },
    ...(installed ? [] : [{ text: `${packageManager} install`, command: true }]),
    ...moduleSteps.map((step): Line => {
      if ("text" in step) return { text: step.text, command: false };
      if ("script" in step)
        return { text: `${PACKAGE_MANAGERS[packageManager].run} ${step.script}`, note: step.note, command: true };
      return { text: step.command, note: step.note, command: true };
    }),
    { text: `${PACKAGE_MANAGERS[packageManager].run} dev`, command: true },
  ];
  return (
    <Box flexDirection="column" marginTop={1}>
      <ThemedText tone="text">Next steps:</ThemedText>
      {lines.map((line) => (
        <ThemedText key={line.text} tone={line.command ? "accent" : "muted"}>
          {"  "}
          {line.text}
          {line.note ? <ThemedText tone="muted">{`  (${line.note})`}</ThemedText> : null}
        </ThemedText>
      ))}
    </Box>
  );
}

/** A failed install fails the command (error); a failed git step doesn't (warning). */
function Outcome({ outcome, failure }: Readonly<{ outcome: StepOutcome; failure: "error" | "warning" }>) {
  const variant = outcome.status === "done" ? "success" : outcome.status === "skipped" ? "info" : failure;
  return <StatusMessage variant={variant}>{outcome.detail}</StatusMessage>;
}

export function ErrorList({ errors }: Readonly<{ errors: readonly string[] }>) {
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
