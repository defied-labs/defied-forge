import { randomBytes } from "node:crypto";
import type { EnvVar } from "@defied-forge/generator";

export const LOCAL_ENV_FILE = ".env";

function localValue(variable: EnvVar): string {
  const { local } = variable;
  if (local === "secret") return randomBytes(32).toString("base64url");
  if (local && "idPrefix" in local) return `${local.idPrefix}-${randomBytes(4).toString("hex")}`;
  return local?.value ?? variable.example;
}

/**
 * The developer's local .env (gitignored by the generated .gitignore): example values, the
 * machine-only values modules ask for, plus a fresh random value (crypto RNG, 32 bytes) for
 * each secret (base64url: it can go inside a connection string). `<KEY>` in a value becomes KEY's value, so
 * DATABASE_URL holds the random password compose gives the database role. Lives here, not in the pure generator, because it's the only non-deterministic
 * output. Never printed.
 */
export function localEnvFile(vars: readonly EnvVar[]): string | undefined {
  if (vars.length === 0) return undefined;
  const values = new Map(vars.map((variable) => [variable.key, localValue(variable)]));
  const lines = vars.map(({ key, description }) => {
    const value = (values.get(key) ?? "").replace(
      /<([A-Z0-9_]+)>/g,
      (token, name: string) => values.get(name) ?? token,
    );
    return `# ${description}\n${key}=${value}`;
  });
  return `# Local values for this machine. Not committed (see .gitignore); .env.example documents every variable.\n\n${lines.join("\n\n")}\n`;
}
