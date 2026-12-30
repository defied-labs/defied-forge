import { readFile, stat } from "node:fs/promises";
import { isAbsolute, relative, resolve } from "node:path";
import { DefiedProvider, detectThemeName, StatusMessage, Summary } from "@defied-forge/cli-ui";
import { summarize, summarizeRun, withRunDefaults } from "@defied-forge/stack-config";
import { renderToString } from "ink";
import type { ReactNode } from "react";
import { CONFIG_FILE, type ForgeFile, MAX_FORGE_JSON_BYTES, parseForgeJson, writerWarning } from "../forge-json.js";
import type { Io } from "./create.js";
import { ErrorList, EXIT, materialize, spinner } from "./materialize.js";

export type GenerateOptions = Readonly<{ config?: string; git?: boolean; install?: boolean; theme?: string }>;

/**
 * `forge generate [target]`: (re)generates a project from an existing forge.json
 * into an empty or missing folder. Never asks anything: forge.json is complete by
 * definition, and run options come from flags or their defaults.
 */
export async function runGenerate(target: string | undefined, options: GenerateOptions, io: Io): Promise<number> {
  let theme: ReturnType<typeof detectThemeName>;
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

  const loaded = await loadConfig(resolve(io.cwd, options.config ?? CONFIG_FILE));
  if (!loaded.ok) return fail(loaded.errors);
  const { config, writer } = loaded.value;
  const run = withRunDefaults({ git: options.git, install: options.install });

  const destination = resolve(io.cwd, target ?? config.name);
  const fromDestination = relative(destination, io.cwd);
  // Generating into the current folder (or a parent) would replace the shell's working directory.
  if (fromDestination === "" || (!fromDestination.startsWith("..") && !isAbsolute(fromDestination))) {
    return fail(["Generate into a new folder, not the current folder or one of its parents."]);
  }

  print(io.stdout, <Summary title="Your project" items={[...summarize(config), ...summarizeRun(run)]} />);
  const warning = writerWarning(writer);
  if (warning) print(io.stdout, <StatusMessage variant="warning">{warning}</StatusMessage>);
  return materialize(config, run, destination, {
    out: (node) => print(io.stdout, node),
    err: (node) => print(io.stderr, node),
    busy: spinner(io.stdout, theme),
  });
}

async function loadConfig(path: string): Promise<{ ok: true; value: ForgeFile } | { ok: false; errors: string[] }> {
  try {
    const stats = await stat(path);
    if (!stats.isFile()) return { ok: false, errors: [`${CONFIG_FILE} path is not a file.`] };
    if (stats.size > MAX_FORGE_JSON_BYTES)
      return {
        ok: false,
        errors: [`${CONFIG_FILE} is larger than ${MAX_FORGE_JSON_BYTES / 1024} KB; it is not a Forge config.`],
      };
    const parsed = parseForgeJson(await readFile(path, "utf8"));
    return parsed.ok ? parsed : { ok: false, errors: [...parsed.errors] };
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT")
      return { ok: false, errors: [`No ${CONFIG_FILE} found. Pass --config <path> or run \`forge create\` first.`] };
    return { ok: false, errors: [`Could not read ${CONFIG_FILE} (${code ?? "unknown error"}).`] };
  }
}
