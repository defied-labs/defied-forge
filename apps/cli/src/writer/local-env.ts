import { randomBytes } from "node:crypto";
import type { EnvVar } from "@defied-forge/generator";

export const LOCAL_ENV_FILE = ".env";

function localValue(variable: EnvVar): string {
  const { local } = variable;
  if (local === "secret") return randomBytes(32).toString("base64");
  if (local && "idPrefix" in local) return `${local.idPrefix}-${randomBytes(4).toString("hex")}`;
  return local?.value ?? variable.example;
}

/**
 * The developer's local .env (gitignored by the generated .gitignore): example values, the
 * machine-only values modules ask for, plus a fresh random value (crypto RNG, 32 bytes) for
 * each secret. Lives here, not in the pure generator, because it's the only non-deterministic
 * output. Never printed.
 */
export function localEnvFile(vars: readonly EnvVar[]): string | undefined {
  if (vars.length === 0) return undefined;
  const lines = vars.map((variable) => `# ${variable.description}\n${variable.key}=${localValue(variable)}`);
  return `# Local values for this machine. Not committed (see .gitignore); .env.example documents every variable.\n\n${lines.join("\n\n")}\n`;
}
