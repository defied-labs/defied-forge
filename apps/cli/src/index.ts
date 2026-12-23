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
  UI_LIBRARIES,
} from "@defied-forge/stack-config";
import { Command, InvalidArgumentError, Option } from "commander";
import { type CreateOptions, EXIT, type Io, runCreate } from "./commands/create.js";
import { type GenerateOptions, runGenerate } from "./commands/generate.js";
import { TAGLINE, VERSION } from "./meta.js";
import { disableCurrentFolderLookup } from "./spawn.js";
import { abortActiveWrites, hasWritten } from "./writer/write-project.js";

// Before anything can start a process: bundled dependencies run commands by bare name too.
disableCurrentFolderLookup();

// Ctrl+C outside the wizard (Ink handles it there): never leave a staging folder or an empty target behind.
// It also lands here when it arrives before the wizard has taken the keyboard, so it says the same thing.
process.once("SIGINT", () => {
  abortActiveWrites();
  if (!hasWritten()) process.stderr.write("Cancelled. Nothing was written.\n");
  process.exit(EXIT.cancelled);
});
// A closed pipe (`forge create ... | head`) must not crash generation halfway: keep going, the output is just lost.
for (const stream of [process.stdout, process.stderr]) {
  stream.on("error", (error: NodeJS.ErrnoException) => {
    if (error.code === "EPIPE") return;
    abortActiveWrites();
    process.exitCode = EXIT.error;
  });
}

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
        command.error(
          seen === flag
            ? `error: option '${flag}' specified more than once.`
            : `error: options '${seen}' and '${flag}' cannot be used together.`,
        );
      seen = flag;
    });
  }
  return command;
}

const program = new Command().name("forge").description(TAGLINE).version(VERSION).showHelpAfterError();

const create = program
  .command("create")
  .description(
    "Create a new application. Asks for anything not passed as a flag; git and install are asked only when the wizard runs.",
  )
  .argument("[project-name]", "folder and package name")
  .addOption(single("--layout <layout>", list(LAYOUTS)))
  .addOption(single("--backend <backend>", list(BACKENDS)))
  .addOption(single("--ui <library>", list(UI_LIBRARIES)))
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
    process.exitCode = await runCreate(name, options, processIo());
  });

const generateCommand = program
  .command("generate")
  .description("Generate a project from an existing forge.json into an empty or missing folder. Never prompts.")
  .argument("[target]", "folder to generate into (default: the name in forge.json)")
  .addOption(single("--config <path>", "forge.json to read (default: ./forge.json)"));
for (const step of RUN_STEPS) toggle(generateCommand, step);
generateCommand
  .addOption(single("--theme <theme>", "dark | light (default: detected)"))
  .action(async (target: string | undefined, options: GenerateOptions) => {
    process.exitCode = await runGenerate(target, options, processIo());
  });

function processIo(): Io {
  return {
    cwd: process.cwd(),
    env: process.env,
    stdin: process.stdin,
    stdout: process.stdout,
    stderr: process.stderr,
    interactive: Boolean(process.stdin.isTTY && process.stdout.isTTY),
  };
}

try {
  await program.parseAsync(process.argv);
} catch (error) {
  // Last line of defence: a bug must still not dump a stack trace or internal paths on users.
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`Unexpected error: ${message}\n`);
  if (process.env.DEFIED_DEBUG === "1" && error instanceof Error) process.stderr.write(`${error.stack}\n`);
  process.exitCode = EXIT.error;
}
