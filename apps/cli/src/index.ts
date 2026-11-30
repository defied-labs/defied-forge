import { Command, InvalidArgumentError, Option } from "commander";
import { type CreateOptions, EXIT, runCreate } from "./commands/create.js";
import {
  ADDONS,
  AUTHS,
  BACKENDS,
  DATABASES,
  LAYOUTS,
  LINTERS,
  PACKAGE_MANAGERS,
  RUN_DEFAULTS,
  RUN_STEPS,
} from "@defied-forge/stack-config";
import { TAGLINE, VERSION } from "./meta.js";

const list = (values: readonly string[]) => values.join(" | ");

/** A value option that refuses to be given twice instead of silently keeping the last value. */
function single(flags: string, description: string): Option {
  return new Option(flags, description).argParser((value: string, previous: string | undefined) => {
    if (previous !== undefined) throw new InvalidArgumentError("specified more than once.");
    return value;
  });
}

/**
 * `--<name>` / `--no-<name>` pair. Not passing either leaves the value undefined
 * (the wizard asks, otherwise the default applies); repeating or contradicting is an error.
 */
function toggle(command: Command, step: (typeof RUN_STEPS)[number]): Command {
  let seen: string | undefined;
  const fallback = RUN_DEFAULTS[step.option] ? step.flag : step.negatedFlag;
  for (const flag of [step.flag, step.negatedFlag]) {
    const isDefault = flag === fallback;
    command.option(flag, `${isDefault ? "(default) " : ""}${flag === step.flag ? step.label : "skip"}`);
    command.on(`option:${flag.slice(2)}`, () => {
      if (seen !== undefined)
        command.error(seen === flag ? `error: option '${flag}' specified more than once.` : `error: options '${seen}' and '${flag}' cannot be used together.`);
      seen = flag;
    });
  }
  return command;
}

const program = new Command().name("forge").description(TAGLINE).version(VERSION).showHelpAfterError();

const create = program
  .command("create")
  .description("Create a new application. Asks for anything not passed as a flag; git and install are asked only when the wizard runs.")
  .argument("[project-name]", "folder and package name")
  .addOption(single("--layout <layout>", list(LAYOUTS)))
  .addOption(single("--backend <backend>", list(BACKENDS)))
  .addOption(single("--db <database>", list(DATABASES)))
  .addOption(single("--auth <auth>", list(AUTHS)))
  .addOption(single("--addons <list>", `comma-separated: ${ADDONS.join(",")} | none`))
  .addOption(single("--lint <linter>", list(LINTERS)))
  .addOption(single("--pm <manager>", list(PACKAGE_MANAGERS)));
for (const step of RUN_STEPS) toggle(create, step);
create
  .option("-y, --yes", "accept defaults for anything not passed")
  .option("--dry-run", "print the resolved config and run options as JSON ({ config, run }) and write nothing")
  .addOption(single("--theme <theme>", "dark | light (default: detected)"))
  .action(async (name: string | undefined, options: CreateOptions) => {
    process.exitCode = await runCreate(name, options, {
      cwd: process.cwd(),
      env: process.env,
      stdin: process.stdin,
      stdout: process.stdout,
      stderr: process.stderr,
      interactive: Boolean(process.stdin.isTTY && process.stdout.isTTY),
    });
  });

try {
  await program.parseAsync(process.argv);
} catch (error) {
  // Last line of defence: a bug must still not dump a stack trace or internal paths on users.
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`Unexpected error: ${message}\n`);
  if (process.env.DEFIED_DEBUG === "1" && error instanceof Error) process.stderr.write(`${error.stack}\n`);
  process.exitCode = EXIT.error;
}
